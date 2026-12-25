import { Injectable, NotFoundException, BadRequestException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AssetEntity } from '../../../database/entities/asset.entity';
import { AssetCombinationEntity } from '../../../database/entities/asset-combination.entity';

/**
 * 素材组合预设子服务（Task 15 SubTask 15.3）
 *
 * 职责：
 *   - 查询组合列表（findAllCombinations）
 *   - 创建组合预设（createCombination）
 *   - 删除组合预设（deleteCombination）
 *
 * 设计意图：保存用户常用的"人物+场景+道具+背景+音乐"组合，便于 AI 创作时快速调用。
 * 从 AssetsService 中拆分组合管理逻辑，主 Service 仅负责协调。
 */
@Injectable()
export class AssetCombinationService {
  private readonly logger = new Logger(AssetCombinationService.name);

  constructor(
    @InjectRepository(AssetEntity)
    private readonly assetRepo: Repository<AssetEntity>,
    @InjectRepository(AssetCombinationEntity)
    private readonly combinationRepo: Repository<AssetCombinationEntity>,
  ) {}

  /**
   * 查询素材组合预设列表
   *
   * 设计意图：按用户隔离，支持关键词模糊匹配名称和描述。
   */
  async findAllCombinations(
    userId: string,
    page = 1,
    limit = 20,
    keyword?: string,
  ): Promise<{ items: AssetCombinationEntity[]; total: number }> {
    try {
      const qb = this.combinationRepo.createQueryBuilder('c');
      qb.andWhere('c.created_by = :userId', { userId });
      if (keyword) {
        qb.andWhere('(c.name LIKE :keyword OR c.description LIKE :keyword)', {
          keyword: `%${keyword}%`,
        });
      }
      qb.orderBy('c.updatedAt', 'DESC')
        .skip((page - 1) * limit)
        .take(limit);
      const [items, total] = await qb.getManyAndCount();
      return { items, total };
    } catch (error) {
      this.logger.error(`查询素材组合列表失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 创建素材组合预设
   */
  async createCombination(
    data: {
      name: string;
      description?: string;
      characterAssetId: string;
      sceneAssetId: string;
      propAssetIds?: string[];
      backgroundAssetId?: string;
      musicAssetId?: string;
      tags?: string[];
    },
    userId: string,
  ): Promise<AssetCombinationEntity> {
    try {
      if (!data.name || !data.characterAssetId || !data.sceneAssetId) {
        throw new BadRequestException('name, characterAssetId, sceneAssetId 不能为空');
      }

      // 校验关联资产是否存在
      const assetIds = [
        data.characterAssetId,
        data.sceneAssetId,
        ...(data.propAssetIds || []),
        data.backgroundAssetId,
        data.musicAssetId,
      ].filter(Boolean) as string[];

      const existingAssets = await this.assetRepo.find({
        where: assetIds.map((id) => ({ id })),
        select: ['id'],
      });
      if (existingAssets.length !== assetIds.length) {
        const missingIds = assetIds.filter(
          (id) => !existingAssets.some((a) => a.id === id),
        );
        throw new BadRequestException(`以下资产 ID 不存在: ${missingIds.join(', ')}`);
      }

      const combination = this.combinationRepo.create({
        name: data.name,
        description: data.description || null,
        characterAssetId: data.characterAssetId,
        sceneAssetId: data.sceneAssetId,
        propAssetIds: data.propAssetIds || [],
        backgroundAssetId: data.backgroundAssetId || null,
        musicAssetId: data.musicAssetId || null,
        tags: data.tags || [],
        createdBy: userId,
      });

      const saved = await this.combinationRepo.save(combination);
      this.logger.log(`素材组合已创建: ${saved.name}, by=${userId}`);
      return saved;
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      this.logger.error(`创建素材组合失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 删除素材组合预设
   */
  async deleteCombination(id: string): Promise<void> {
    try {
      const combination = await this.combinationRepo.findOne({ where: { id } });
      if (!combination) {
        throw new NotFoundException(`素材组合 ${id} 不存在`);
      }
      await this.combinationRepo.remove(combination);
      this.logger.log(`素材组合已删除: ${id}`);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`删除素材组合失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }
}
