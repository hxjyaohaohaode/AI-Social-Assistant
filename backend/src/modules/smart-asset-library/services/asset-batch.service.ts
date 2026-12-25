import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { SmartAssetEntity } from '../entities/smart-asset.entity';
import { SmartAssetClusterItemEntity } from '../entities/smart-asset-cluster-item.entity';
import { SmartAssetClusterEntity } from '../entities/smart-asset-cluster.entity';
import { SmartAssetService } from './smart-asset.service';

/**
 * 智能素材批量操作服务（Task 2.2 / H-04）
 *
 * owner 口径：SmartAssetEntity.userId 为素材归属字段；批量删除复用
 * SmartAssetService.remove（内部经 asset-recycle 校验 { id, userId }，
 * 不存在或非本人统一 404 → 计入 failedIds）。
 *
 * 批量加聚类：逐条校验素材归属后写入 cluster_item 关联；已存在的关联
 * 幂等跳过（不重复插入），不存在的 cluster 整体 404。
 */
@Injectable()
export class AssetBatchService {
  private readonly logger = new Logger(AssetBatchService.name);

  constructor(
    private readonly smartAssetService: SmartAssetService,
    @InjectRepository(SmartAssetEntity)
    private readonly assetRepo: Repository<SmartAssetEntity>,
    @InjectRepository(SmartAssetClusterEntity)
    private readonly clusterRepo: Repository<SmartAssetClusterEntity>,
    @InjectRepository(SmartAssetClusterItemEntity)
    private readonly clusterItemRepo: Repository<SmartAssetClusterItemEntity>,
  ) {}

  /** 批量软删除（走回收站，复用单条 remove 链路；返回 recycleIds 供恢复提示） */
  async batchDelete(
    ids: string[],
    userId: string,
  ): Promise<{ deleted: number; failed: number; failedIds: string[]; recycleIds: string[] }> {
    const failedIds: string[] = [];
    const recycleIds: string[] = [];
    let deleted = 0;
    for (const id of ids) {
      try {
        const result = await this.smartAssetService.remove(id, userId);
        deleted += 1;
        recycleIds.push(result.recycleId);
      } catch {
        failedIds.push(id);
      }
    }
    this.logger.log(`批量删除素材: total=${ids.length} deleted=${deleted} failed=${failedIds.length} by=${userId}`);
    return { deleted, failed: failedIds.length, failedIds, recycleIds };
  }

  /** 批量加入聚类（归属校验 + 幂等关联） */
  async batchAddToCluster(
    clusterId: string,
    assetIds: string[],
    userId: string,
  ): Promise<{ added: number; failed: number; failedIds: string[] }> {
    const cluster = await this.clusterRepo.findOne({ where: { id: clusterId } });
    if (!cluster) {
      throw new NotFoundException(`聚类不存在: ${clusterId}`);
    }

    // 圈定本人素材（越权/不存在的 assetId 不进入执行）
    const owned = await this.assetRepo.find({
      where: { id: In(assetIds), userId },
      select: ['id'],
    });
    const ownedIds = new Set(owned.map((a) => a.id));

    const failedIds: string[] = assetIds.filter((id) => !ownedIds.has(id));
    let added = 0;
    for (const id of assetIds) {
      if (!ownedIds.has(id)) continue;
      const exists = await this.clusterItemRepo.findOne({ where: { clusterId, assetId: id } });
      if (exists) {
        // 幂等：已在聚类中的素材计为成功但不重复写入
        added += 1;
        continue;
      }
      await this.clusterItemRepo.save(
        this.clusterItemRepo.create({ clusterId, assetId: id, role: 'related' }),
      );
      added += 1;
    }
    this.logger.log(`批量加入聚类: cluster=${clusterId} total=${assetIds.length} added=${added} failed=${failedIds.length} by=${userId}`);
    return { added, failed: failedIds.length, failedIds };
  }

  /** 导出素材元数据（仅本人素材；ids 为空导出全部可见，上限保护） */
  async listForExport(ids: string[], userId: string, limit = 5000): Promise<SmartAssetEntity[]> {
    const where: Record<string, unknown> = { userId };
    if (ids.length > 0) {
      where.id = In(ids);
    }
    return this.assetRepo.find({
      where,
      order: { createdAt: 'DESC' },
      take: Math.min(limit, 5000),
    });
  }
}