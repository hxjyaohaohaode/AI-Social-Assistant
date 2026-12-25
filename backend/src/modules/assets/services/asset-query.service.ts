import { Injectable, NotFoundException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AssetEntity } from '../../../database/entities/asset.entity';
import { MinioClientService } from '../minio-client.service';

/**
 * 素材查询与基础管理子服务
 *
 * 职责：
 *   - 列表查询（findAll）
 *   - 关键词搜索（search）
 *   - 单条查询（getAssetById）
 *   - 删除（remove）
 *   - 标签更新（updateTags）
 *
 * 设计意图：从 AssetsService 中拆分"查询与管理"相关逻辑，主 Service 仅负责协调。
 */
@Injectable()
export class AssetQueryService {
  private readonly logger = new Logger(AssetQueryService.name);

  constructor(
    @InjectRepository(AssetEntity)
    private readonly assetRepo: Repository<AssetEntity>,
    private readonly minioClient: MinioClientService,
  ) {}

  /**
   * 分页查询素材列表，支持按分类/类型/关键词/标签多维度筛选
   */
  async findAll(
    page = 1,
    limit = 20,
    category?: string,
    type?: string,
    keyword?: string,
    tags?: string[],
  ): Promise<{ items: AssetEntity[]; total: number }> {
    try {
      const qb = this.assetRepo.createQueryBuilder('a');
      if (category) {
        qb.andWhere('a.category = :category', { category });
      }
      if (type) {
        // 字段对齐：前端 type 参数应过滤 fileType（image/video/audio/document），而非 category
        qb.andWhere('a.fileType = :type', { type });
      }
      if (keyword) {
        // 关键词模糊匹配文件名和分类，与 search 方法保持一致
        qb.andWhere('(a.fileName LIKE :keyword OR a.category LIKE :keyword)', { keyword: `%${keyword}%` });
      }
      if (tags && tags.length > 0) {
        // tags 为 simple-array 类型（逗号分隔字符串），使用 LIKE 匹配每个标签
        tags.forEach((tag, i) => {
          qb.andWhere(`a.tags LIKE :tag${i}`, { [`tag${i}`]: `%${tag}%` });
        });
      }
      qb.orderBy('a.createdAt', 'DESC')
        .skip((page - 1) * limit)
        .take(limit);
      const [items, total] = await qb.getManyAndCount();
      return { items, total };
    } catch (error) {
      this.logger.error(`查询资产列表失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 关键词搜索素材，支持按文件类型过滤
   */
  async search(
    keyword: string,
    page = 1,
    limit = 20,
    type?: string,
  ): Promise<{ items: AssetEntity[]; total: number }> {
    try {
      const qb = this.assetRepo.createQueryBuilder('a');
      qb.andWhere('(a.fileName LIKE :keyword OR a.category LIKE :keyword)', { keyword: `%${keyword}%` });
      if (type) {
        qb.andWhere('a.fileType = :type', { type });
      }
      qb.orderBy('a.createdAt', 'DESC')
        .skip((page - 1) * limit)
        .take(limit);
      const [items, total] = await qb.getManyAndCount();
      return { items, total };
    } catch (error) {
      this.logger.error(`搜索资产失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 按 ID 查询素材，查询失败返回 null（不抛异常，便于上层做容错处理）
   */
  async getAssetById(id: string): Promise<AssetEntity | null> {
    try {
      return await this.assetRepo.findOne({ where: { id } });
    } catch (error) {
      this.logger.error(`查询资产失败: ${(error as Error).message}`);
      return null;
    }
  }

  /**
   * 删除素材（2026-08-23 P2 顺序修复）：先删数据库记录，再删 MinIO 对象。
   *
   * 设计意图：若先删对象后删记录，MinIO 删除失败会留下"悬空记录"
   * （DB 指向不存在的文件，前端访问必 404 且无法自愈）；
   * 反过来 DB 先删、对象删除失败仅产生孤儿对象（无记录引用，
   * 可由存储清扫任务统一回收），影响面更小。
   */
  async remove(id: string): Promise<void> {
    try {
      const asset = await this.assetRepo.findOne({ where: { id } });
      if (!asset) {
        throw new NotFoundException(`资产 ${id} 不存在`);
      }
      await this.assetRepo.remove(asset);
      try {
        await this.minioClient.delete(asset.storagePath);
      } catch (storageErr) {
        // 记录已删除，对象删除失败仅告警（孤儿对象可清扫，不留悬空记录）
        this.logger.error(
          `存储对象删除失败（孤儿对象待清扫）: path=${asset.storagePath}, ${(storageErr as Error).message}`,
        );
      }
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`删除资产失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 更新资产标签（Task 15 SubTask 15.2）
   *
   * 设计意图：覆盖式更新标签数组，前端标签编辑器保存时调用。
   * 不做差量合并，避免客户端与服务端标签状态不一致。
   */
  async updateTags(id: string, tags: string[]): Promise<AssetEntity> {
    try {
      const asset = await this.assetRepo.findOne({ where: { id } });
      if (!asset) {
        throw new NotFoundException(`资产 ${id} 不存在`);
      }
      asset.tags = tags;
      return this.assetRepo.save(asset);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`更新资产标签失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }
}
