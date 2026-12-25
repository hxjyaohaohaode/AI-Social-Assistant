/**
 * 素材回收站服务
 *
 * 设计意图：
 *   1. 软删除：删除前二次确认，将原数据快照存入 recycle_bin 表
 *   2. 有效期：默认 30 天，过期后由定时任务清理（可配置 15/30 天）
 *   3. 恢复：从回收站恢复素材，清除 deletedAt 标记
 *   4. 彻底删除：永久删除素材记录与关联文件
 *
 * 数据流：
 *   软删除 → asset.deletedAt = now + recycle_bin.originalData = asset 快照
 *   恢复   → asset.deletedAt = null + 删除 recycle_bin 记录
 *   彻底删除 → 删除 asset 记录 + 删除 recycle_bin 记录 + 删除本地文件
 *
 * 信息时效：截至 2026-07-18
 */
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SmartAssetEntity } from '../entities/smart-asset.entity';
import { RecycleBinEntity } from '../../../common/entities/recycle-bin.entity';
import { AssetUploadService } from './asset-upload.service';

/** 回收站实体类型标识 */
const ENTITY_TYPE = 'smart_asset';

/** 默认过期天数 */
const DEFAULT_EXPIRE_DAYS = 30;

@Injectable()
export class AssetRecycleService {
  private readonly logger = new Logger(AssetRecycleService.name);

  constructor(
    @InjectRepository(SmartAssetEntity)
    private readonly assetRepo: Repository<SmartAssetEntity>,
    @InjectRepository(RecycleBinEntity)
    private readonly recycleRepo: Repository<RecycleBinEntity>,
    private readonly uploadService: AssetUploadService,
  ) {}

  /**
   * 软删除素材（放入回收站）
   * @param assetId 素材 ID
   * @param userId 用户 ID（用于权限校验）
   * @param expireDays 过期天数（默认 30 天）
   */
  async softDelete(
    assetId: string,
    userId: string,
    expireDays: number = DEFAULT_EXPIRE_DAYS,
  ): Promise<{ success: boolean; recycleId: string }> {
    try {
      // 查找素材并校验归属
      const asset = await this.assetRepo.findOne({
        where: { id: assetId, userId },
      });
      if (!asset) {
        throw new NotFoundException(`素材不存在或无权操作: ${assetId}`);
      }
      if (asset.deletedAt) {
        throw new Error(`素材已在回收站中: ${assetId}`);
      }

      // 软删除：设置 deletedAt
      asset.deletedAt = new Date();
      await this.assetRepo.save(asset);

      // 创建回收站记录（快照原数据）
      const expireAt = new Date();
      expireAt.setDate(expireAt.getDate() + expireDays);

      const recycleRecord = this.recycleRepo.create({
        userId,
        entityType: ENTITY_TYPE,
        entityId: assetId,
        originalData: asset as unknown as Record<string, unknown>,
        deletedAt: new Date(),
        expireAt,
        restorable: true,
      });
      const saved = await this.recycleRepo.save(recycleRecord);

      this.logger.log(`素材已软删除: ${assetId} → 回收站 ${saved.id}`);
      return { success: true, recycleId: saved.id };
    } catch (error) {
      this.logger.error(`软删除失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /**
   * 从回收站恢复素材
   * @param recycleId 回收站记录 ID
   * @param userId 用户 ID（用于权限校验）
   */
  async restore(
    recycleId: string,
    userId: string,
  ): Promise<{ success: boolean; assetId: string }> {
    try {
      // 查找回收站记录
      const recycleRecord = await this.recycleRepo.findOne({
        where: { id: recycleId, userId, entityType: ENTITY_TYPE },
      });
      if (!recycleRecord) {
        throw new NotFoundException(`回收站记录不存在: ${recycleId}`);
      }
      if (!recycleRecord.restorable) {
        throw new Error(`该记录不可恢复: ${recycleId}`);
      }

      // 恢复素材：清除 deletedAt
      const asset = await this.assetRepo.findOne({
        where: { id: recycleRecord.entityId },
      });
      if (!asset) {
        throw new NotFoundException(`素材记录已丢失: ${recycleRecord.entityId}`);
      }
      asset.deletedAt = null;
      await this.assetRepo.save(asset);

      // 删除回收站记录
      await this.recycleRepo.delete(recycleId);

      this.logger.log(`素材已恢复: ${asset.id}`);
      return { success: true, assetId: asset.id };
    } catch (error) {
      this.logger.error(`恢复失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /**
   * 彻底删除素材（永久删除）
   * @param recycleId 回收站记录 ID
   * @param userId 用户 ID（用于权限校验）
   */
  async permanentDelete(
    recycleId: string,
    userId: string,
  ): Promise<{ success: boolean; assetId: string }> {
    try {
      // 查找回收站记录
      const recycleRecord = await this.recycleRepo.findOne({
        where: { id: recycleId, userId, entityType: ENTITY_TYPE },
      });
      if (!recycleRecord) {
        throw new NotFoundException(`回收站记录不存在: ${recycleId}`);
      }

      const assetId = recycleRecord.entityId;

      // 删除素材记录
      const asset = await this.assetRepo.findOne({
        where: { id: assetId },
      });
      if (asset) {
        // 删除本地文件（容错，文件不存在不报错）
        if (asset.filePath) {
          await this.uploadService.deleteLocalFile(asset.filePath);
        }
        if (asset.thumbnailPath) {
          await this.uploadService.deleteLocalFile(asset.thumbnailPath);
        }
        await this.assetRepo.delete(assetId);
      }

      // 删除回收站记录
      await this.recycleRepo.delete(recycleId);

      this.logger.log(`素材已彻底删除: ${assetId}`);
      return { success: true, assetId };
    } catch (error) {
      this.logger.error(`彻底删除失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /**
   * 查询回收站列表
   * @param userId 用户 ID
   * @param page 页码
   * @param pageSize 每页数量
   */
  async listRecycleBin(
    userId: string,
    page = 1,
    pageSize = 20,
  ): Promise<{
    items: RecycleBinEntity[];
    total: number;
    page: number;
    pageSize: number;
  }> {
    try {
      const [items, total] = await this.recycleRepo.findAndCount({
        where: { userId, entityType: ENTITY_TYPE },
        order: { deletedAt: 'DESC' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      return { items, total, page, pageSize };
    } catch (error) {
      this.logger.error(`查询回收站失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /**
   * 获取单个回收站记录
   * @param recycleId 回收站记录 ID
   */
  async getRecycleItem(recycleId: string): Promise<RecycleBinEntity> {
    const record = await this.recycleRepo.findOne({
      where: { id: recycleId },
    });
    if (!record) {
      throw new NotFoundException(`回收站记录不存在: ${recycleId}`);
    }
    return record;
  }

  /**
   * 按原始实体 ID 查找回收站记录
   * 用于 POST /:id/restore 和 DELETE /:id/permanent 路由
   * @param entityId 原始素材 ID
   * @param userId 用户 ID（用于权限校验）
   */
  async getRecycleItemByEntityId(
    entityId: string,
    userId: string,
  ): Promise<RecycleBinEntity> {
    const record = await this.recycleRepo.findOne({
      where: { entityId, userId, entityType: ENTITY_TYPE },
    });
    if (!record) {
      throw new NotFoundException(
        `回收站记录不存在（素材 ID: ${entityId}）`,
      );
    }
    return record;
  }
}
