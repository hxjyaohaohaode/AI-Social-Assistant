import { Injectable, NotFoundException, BadRequestException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AssetEntity } from '../../../database/entities/asset.entity';
import { AssetUploadService } from './asset-upload.service';

/**
 * 素材版本管理子服务（Task 15 SubTask 15.2）
 *
 * 职责：
 *   - 上传新版本（uploadVersion）
 *   - 查询版本历史（getVersions）
 *   - 回滚到指定版本（rollbackVersion）
 *
 * 设计意图：
 *   - 保留旧版本，旧版本的 isCurrent 置为 false
 *   - 新版本 parentAssetId 指向根版本（若 parentId 本身是根，则直接用其 id；
 *     若 parentId 已有 parentAssetId，则继承之，保证版本链指向同一根）
 *   - 新版本 version = 根版本当前最大 version + 1
 *   - 新版本 isCurrent = true
 *
 * 从 AssetsService 中拆分出版本管理逻辑，主 Service 仅负责协调。
 */
@Injectable()
export class AssetVersionService {
  private readonly logger = new Logger(AssetVersionService.name);

  constructor(
    @InjectRepository(AssetEntity)
    private readonly assetRepo: Repository<AssetEntity>,
    private readonly uploadService: AssetUploadService,
  ) {}

  /**
   * 上传新版本
   *
   * 参数：
   *   - parentId: 任意版本的资产 ID（前端不感知根版本概念）
   *   - file: 新版本文件
   *   - userId: 上传者
   *   - options: 复用 upload 方法的可选参数（tags/category/source 等）
   */
  async uploadVersion(
    parentId: string,
    file: { originalname: string; mimetype: string; size: number; buffer: Buffer },
    userId: string,
    options: {
      tags?: string[];
      category?: string;
      source?: string;
      sourceTaskId?: string;
      width?: number;
      height?: number;
      duration?: number;
      autoTag?: boolean;
      prompt?: string;
    } = {},
  ): Promise<AssetEntity> {
    try {
      const parent = await this.assetRepo.findOne({ where: { id: parentId } });
      if (!parent) {
        throw new NotFoundException(`父资产 ${parentId} 不存在`);
      }

      // 解析根版本 ID：若 parent 本身是根（parentAssetId=null），则 rootId = parent.id；否则继承 parent.parentAssetId
      const rootId = parent.parentAssetId || parent.id;

      // 查询当前版本链的最大 version 号
      const versionsInChain = await this.assetRepo.find({
        where: [
          { id: rootId },
          { parentAssetId: rootId },
        ],
        select: ['id', 'version', 'isCurrent'],
      });
      const maxVersion = versionsInChain.reduce((max, v) => Math.max(max, v.version), 0);
      const nextVersion = maxVersion + 1;

      // 将版本链中所有 isCurrent=true 的记录置为 false（理论上只有一条）
      const toUnsetCurrent = versionsInChain.filter((v) => v.isCurrent);
      if (toUnsetCurrent.length > 0) {
        await this.assetRepo.update(
          toUnsetCurrent.map((v) => v.id),
          { isCurrent: false },
        );
      }

      // 复用 upload 逻辑上传新版本文件，再覆盖版本相关字段
      const newAsset = await this.uploadService.upload(file, userId, {
        ...options,
        category: options.category || parent.category,
        tags: options.tags || parent.tags,
      });

      newAsset.version = nextVersion;
      newAsset.parentAssetId = rootId;
      newAsset.isCurrent = true;

      const saved = await this.assetRepo.save(newAsset);
      this.logger.log(
        `资产 ${rootId} 新版本已上传: v${nextVersion}, assetId=${saved.id}, by=${userId}`,
      );
      return saved;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`上传新版本失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 获取版本历史
   *
   * 返回某资产的所有版本（按 version 倒序）。
   * 支持传入任意版本 ID：内部会解析为根版本后查询整条版本链。
   */
  async getVersions(assetId: string): Promise<AssetEntity[]> {
    try {
      const asset = await this.assetRepo.findOne({ where: { id: assetId } });
      if (!asset) {
        throw new NotFoundException(`资产 ${assetId} 不存在`);
      }
      const rootId = asset.parentAssetId || asset.id;
      const versions = await this.assetRepo.find({
        where: [
          { id: rootId },
          { parentAssetId: rootId },
        ],
        order: { version: 'DESC' },
      });
      return versions;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`获取版本历史失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 回滚到指定版本
   *
   * 设计意图：
   *   - 将 targetVersionId 对应的版本设为 isCurrent=true
   *   - 同版本链中其他所有版本的 isCurrent 置为 false
   *   - 不删除任何版本，保留完整历史
   *
   * 参数：
   *   - assetId: 当前资产 ID（用于解析版本链，任意版本均可）
   *   - targetVersionId: 要回滚到的目标版本 ID
   */
  async rollbackVersion(assetId: string, targetVersionId: string): Promise<AssetEntity> {
    try {
      const asset = await this.assetRepo.findOne({ where: { id: assetId } });
      if (!asset) {
        throw new NotFoundException(`资产 ${assetId} 不存在`);
      }
      const rootId = asset.parentAssetId || asset.id;

      const target = await this.assetRepo.findOne({ where: { id: targetVersionId } });
      if (!target) {
        throw new NotFoundException(`目标版本 ${targetVersionId} 不存在`);
      }

      // 校验目标版本是否属于同一版本链
      const targetRootId = target.parentAssetId || target.id;
      if (targetRootId !== rootId) {
        throw new BadRequestException(
          `目标版本 ${targetVersionId} 不属于资产 ${rootId} 的版本链`,
        );
      }

      // 将版本链中所有 isCurrent=true 的记录置为 false
      const versionsInChain = await this.assetRepo.find({
        where: [
          { id: rootId },
          { parentAssetId: rootId },
        ],
        select: ['id', 'isCurrent'],
      });
      const toUnsetCurrent = versionsInChain.filter((v) => v.isCurrent);
      if (toUnsetCurrent.length > 0) {
        await this.assetRepo.update(
          toUnsetCurrent.map((v) => v.id),
          { isCurrent: false },
        );
      }

      // 将目标版本设为当前版本
      target.isCurrent = true;
      const saved = await this.assetRepo.save(target);
      this.logger.log(
        `资产 ${rootId} 已回滚到版本 v${target.version}, assetId=${target.id}`,
      );
      return saved;
    } catch (error) {
      if (error instanceof NotFoundException || error instanceof BadRequestException) throw error;
      this.logger.error(`回滚版本失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }
}
