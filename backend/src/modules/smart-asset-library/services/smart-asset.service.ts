/**
 * 智能素材主服务 — 子 Service 的协调中心
 *
 * 设计意图：
 *   1. CRUD 操作：素材的增删改查，统一入口
 *   2. 子 Service 协调：上传/识别/聚类/关系/搜索/回收站 各司其职
 *   3. 审计日志：所有写操作记录到 audit_log 表（容错，写入失败不阻塞主流程）
 *   4. 查询能力：支持按 type/tags/clusterId 多维筛选 + 分页
 *
 * 信息时效：截至 2026-07-18
 */
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { SmartAssetEntity } from '../entities/smart-asset.entity';
import { SmartAssetTagEntity } from '../entities/smart-asset-tag.entity';
import {
  SmartAssetClusterItemEntity,
} from '../entities/smart-asset-cluster-item.entity';
import {
  AuditLogEntity,
  AuditAction,
} from '../../../common/entities/audit-log.entity';
import { UploadAssetDto } from '../dto/upload-asset.dto';
import { UpdateAssetDto } from '../dto/update-asset.dto';
import { BatchTagDto } from '../dto/batch-tag.dto';
import { QueryAssetDto } from '../dto/query-asset.dto';
import { AssetUploadService } from './asset-upload.service';
import { AssetRecognitionService } from './asset-recognition.service';
import { AssetClusterService } from './asset-cluster.service';
import { AssetRelationService } from './asset-relation.service';
import { AssetSearchService } from './asset-search.service';
import { AssetRecycleService } from './asset-recycle.service';

@Injectable()
export class SmartAssetService {
  private readonly logger = new Logger(SmartAssetService.name);

  constructor(
    @InjectRepository(SmartAssetEntity)
    private readonly assetRepo: Repository<SmartAssetEntity>,
    @InjectRepository(SmartAssetTagEntity)
    private readonly tagRepo: Repository<SmartAssetTagEntity>,
    @InjectRepository(SmartAssetClusterItemEntity)
    private readonly clusterItemRepo: Repository<SmartAssetClusterItemEntity>,
    @InjectRepository(AuditLogEntity)
    private readonly auditRepo: Repository<AuditLogEntity>,
    private readonly uploadService: AssetUploadService,
    private readonly recognitionService: AssetRecognitionService,
    private readonly clusterService: AssetClusterService,
    private readonly relationService: AssetRelationService,
    private readonly searchService: AssetSearchService,
    private readonly recycleService: AssetRecycleService,
  ) {}

  /** 上传素材 */
  async upload(file: Express.Multer.File, userId: string, dto: UploadAssetDto) {
    const result = await this.uploadService.uploadFile(
      file,
      userId,
      dto.type,
      dto.source || 'upload',
      dto.metadata,
    );
    await this.writeAuditLog(userId, 'create', 'smart_asset', result.entity.id, undefined, result.entity as unknown as Record<string, unknown>);
    return result;
  }

  /** 查询素材详情 */
  async findOne(id: string, userId: string): Promise<SmartAssetEntity> {
    // owner 口径（Wave 8 复审 H-2）：单条读复合 userId，越权/不存在统一 404
    const asset = await this.assetRepo.findOne({ where: { id, userId } });
    if (!asset) throw new NotFoundException(`素材不存在: ${id}`);
    return asset;
  }

  /**
   * 查询素材列表（支持多维筛选 + 分页）
   */
  async findAll(query: QueryAssetDto, userId: string): Promise<{
    items: SmartAssetEntity[];
    total: number;
    page: number;
    pageSize: number;
  }> {
    const page = query.page || 1;
    const pageSize = query.pageSize || 20;
    const where: Record<string, unknown> = { userId, deletedAt: null };

    if (query.type) {
      where.type = query.type;
    }

    // 标签筛选：先查标签表获取匹配的 assetId
    let tagAssetIds: string[] | undefined;
    if (query.tags && query.tags.length > 0) {
      const tags = await this.tagRepo.find({
        where: { tagValue: In(query.tags) },
      });
      tagAssetIds = [...new Set(tags.map((t) => t.assetId))];
      if (tagAssetIds.length === 0) {
        return { items: [], total: 0, page, pageSize };
      }
      where.id = In(tagAssetIds);
    }

    // 聚类筛选：先查关联表获取 assetId
    if (query.clusterId) {
      const items = await this.clusterItemRepo.find({
        where: { clusterId: query.clusterId },
      });
      const clusterAssetIds = items.map((i) => i.assetId);
      if (clusterAssetIds.length === 0) {
        return { items: [], total: 0, page, pageSize };
      }
      where.id = In(clusterAssetIds);
    }

    const [items, total] = await this.assetRepo.findAndCount({
      where,
      skip: (page - 1) * pageSize,
      take: pageSize,
      order: { createdAt: 'DESC' },
    });
    return { items, total, page, pageSize };
  }

  /** 更新素材 */
  async update(id: string, dto: UpdateAssetDto, userId: string) {
    const asset = await this.findOne(id, userId);
    const before = { ...asset };
    if (dto.filePath !== undefined) asset.filePath = dto.filePath;
    if (dto.metadata !== undefined) {
      asset.metadata = { ...asset.metadata, ...dto.metadata };
    }
    const saved = await this.assetRepo.save(asset);
    await this.writeAuditLog(userId, 'update', 'smart_asset', id, before as unknown as Record<string, unknown>, saved as unknown as Record<string, unknown>);
    return saved;
  }

  /** 软删除素材 */
  async remove(id: string, userId: string) {
    const result = await this.recycleService.softDelete(id, userId);
    await this.writeAuditLog(userId, 'delete', 'smart_asset', id);
    return result;
  }

  /** 恢复素材（按回收站记录 ID） */
  async restore(recycleId: string, userId: string) {
    return this.recycleService.restore(recycleId, userId);
  }

  /** 彻底删除（按回收站记录 ID） */
  async permanentDelete(recycleId: string, userId: string) {
    return this.recycleService.permanentDelete(recycleId, userId);
  }

  /**
   * 按素材 ID 恢复（查找对应的回收站记录后恢复）
   * 用于 POST /:id/restore 路由
   */
  async restoreByAssetId(assetId: string, userId: string) {
    const recycleItem = await this.recycleService.getRecycleItemByEntityId(assetId, userId);
    return this.recycleService.restore(recycleItem.id, userId);
  }

  /**
   * 按素材 ID 彻底删除（查找对应的回收站记录后永久删除）
   * 用于 DELETE /:id/permanent 路由
   */
  async permanentDeleteByAssetId(assetId: string, userId: string) {
    const recycleItem = await this.recycleService.getRecycleItemByEntityId(assetId, userId);
    return this.recycleService.permanentDelete(recycleItem.id, userId);
  }

  /** 批量打标签 */
  async batchTags(dto: BatchTagDto, userId: string) {
    const allTags: SmartAssetTagEntity[] = [];
    for (const assetId of dto.assetIds) {
      const tags = await this.recognitionService.saveTags(
        assetId,
        dto.tags.map((t) => ({
          tagType: t.tagType,
          tagValue: t.tagValue,
          confidence: t.confidence,
        })),
        'manual',
      );
      allTags.push(...tags);
    }
    await this.writeAuditLog(userId, 'update', 'smart_asset_batch', dto.assetIds.join(','));
    return { count: allTags.length, tags: allTags };
  }

  /** 触发 AI 识别（owner 口径：仅本人素材可触发，防越权消耗 AI 资源/写他人标签） */
  async recognize(assetId: string, userId: string) {
    return this.recognitionService.recognizeAsset(assetId, undefined, userId);
  }

  /** 查询素材标签（owner 口径：先校验素材归属，越权统一 404） */
  async getTags(assetId: string, userId: string): Promise<SmartAssetTagEntity[]> {
    await this.findOne(assetId, userId);
    return this.tagRepo.find({ where: { assetId }, order: { createdAt: 'DESC' } });
  }

  /** 创建聚类 */
  async createCluster(dto: Parameters<AssetClusterService['createCluster']>[0]) {
    return this.clusterService.createCluster(dto);
  }

  /** 查询聚类列表 */
  async listClusters(clusterType?: Parameters<AssetClusterService['listClusters']>[0]) {
    return this.clusterService.listClusters(clusterType);
  }

  /** 创建关系（owner 口径：两端素材均须属于本人） */
  async createRelation(
    dto: Parameters<AssetRelationService['createRelation']>[0],
    userId: string,
  ) {
    return this.relationService.createRelation(dto, userId);
  }

  /** 查询关系（owner 口径：仅返回本人素材发起的关系） */
  async listRelations(
    assetId: string | undefined,
    relationType: Parameters<AssetRelationService['listRelations']>[1],
    userId: string,
  ) {
    return this.relationService.listRelations(assetId, relationType, userId);
  }

  /** 语义搜索 */
  async semanticSearch(
    query: string,
    userId: string,
    limit = 10,
    type?: 'image' | 'video',
  ) {
    return this.searchService.semanticSearch(query, userId, limit, type);
  }

  /** 查询回收站 */
  async listRecycleBin(userId: string, page = 1, pageSize = 20) {
    return this.recycleService.listRecycleBin(userId, page, pageSize);
  }

  /**
   * 写入审计日志（容错，失败不阻塞主流程）
   */
  private async writeAuditLog(
    userId: string,
    action: AuditAction,
    entityType: string,
    entityId: string,
    beforeData?: Record<string, unknown>,
    afterData?: Record<string, unknown>,
  ): Promise<void> {
    try {
      await this.auditRepo.save(
        this.auditRepo.create({
          userId,
          action,
          entityType,
          entityId,
          beforeData: beforeData || null,
          afterData: afterData || null,
        }),
      );
    } catch (error) {
      this.logger.warn(`审计日志写入失败: ${(error as Error).message}`);
    }
  }
}
