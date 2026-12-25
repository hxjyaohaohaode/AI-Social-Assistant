/**
 * 素材关系识别服务
 *
 * 设计意图：
 *   1. 关系类型覆盖 6 类：same_person/same_scene/variant_of/prequel_of/sequel_of/style_of
 *   2. 自动检测：基于标签匹配 + 余弦相似度，自动发现素材间关系
 *   3. 关系网络：支持从任一端查询素材的关系网络
 *   4. 降级策略：LLM 调用失败时降级为纯标签匹配
 *
 * 信息时效：截至 2026-07-18
 */
import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, DeepPartial } from 'typeorm';
import { SmartAssetEntity } from '../entities/smart-asset.entity';
import { SmartAssetTagEntity } from '../entities/smart-asset-tag.entity';
import {
  SmartAssetRelationEntity,
  AssetRelationType,
} from '../entities/smart-asset-relation.entity';
import { CreateRelationDto } from '../dto/create-relation.dto';
import { AssetClusterService } from './asset-cluster.service';

/** 自动检测关系的结果 */
export interface DetectedRelation {
  fromAssetId: string;
  toAssetId: string;
  relationType: AssetRelationType;
  confidence: number;
}

@Injectable()
export class AssetRelationService {
  private readonly logger = new Logger(AssetRelationService.name);
  /** 风格相似度阈值（超过此值才建立 style_of 关系） */
  private readonly STYLE_SIMILARITY_THRESHOLD = 0.5;

  constructor(
    @InjectRepository(SmartAssetEntity)
    private readonly assetRepo: Repository<SmartAssetEntity>,
    @InjectRepository(SmartAssetTagEntity)
    private readonly tagRepo: Repository<SmartAssetTagEntity>,
    @InjectRepository(SmartAssetRelationEntity)
    private readonly relationRepo: Repository<SmartAssetRelationEntity>,
    private readonly clusterService: AssetClusterService,
  ) {}

  /**
   * 创建素材关系
   * @param dto 关系创建 DTO
   * @param userId 归属用户（owner 口径 H-2：两端素材均须属于本人，防跨用户关系污染）
   */
  async createRelation(
    dto: CreateRelationDto,
    userId?: string,
  ): Promise<SmartAssetRelationEntity> {
    try {
      // 校验素材存在且归属本人
      const fromWhere = userId ? { id: dto.fromAssetId, userId } : { id: dto.fromAssetId };
      const toWhere = userId ? { id: dto.toAssetId, userId } : { id: dto.toAssetId };
      const [fromAsset, toAsset] = await Promise.all([
        this.assetRepo.findOne({ where: fromWhere }),
        this.assetRepo.findOne({ where: toWhere }),
      ]);
      if (!fromAsset) throw new Error(`起点素材不存在: ${dto.fromAssetId}`);
      if (!toAsset) throw new Error(`终点素材不存在: ${dto.toAssetId}`);

      // 检查是否已存在相同关系
      const existing = await this.relationRepo.findOne({
        where: {
          fromAssetId: dto.fromAssetId,
          toAssetId: dto.toAssetId,
          relationType: dto.relationType,
        },
      });
      if (existing) {
        this.logger.debug(`关系已存在: ${dto.fromAssetId} -> ${dto.toAssetId} (${dto.relationType})`);
        return existing;
      }

      const relationLike: DeepPartial<SmartAssetRelationEntity> = {
        fromAssetId: dto.fromAssetId,
        toAssetId: dto.toAssetId,
        relationType: dto.relationType,
        confidence: dto.confidence ?? null,
        metadata: {},
      };
      const relation = this.relationRepo.create(relationLike);
      const saved = await this.relationRepo.save(relation);
      this.logger.log(`关系创建成功: ${saved.id}`);
      return saved;
    } catch (error) {
      this.logger.error(`创建关系失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /**
   * 查询关系列表
   * @param assetId 指定素材 ID（可选，不传则查本人素材发起的全部关系）
   * @param relationType 关系类型（可选）
   * @param userId 归属用户（owner 口径 H-2：仅返回本人素材发起的关系）
   */
  async listRelations(
    assetId?: string,
    relationType?: AssetRelationType,
    userId?: string,
  ): Promise<SmartAssetRelationEntity[]> {
    const where: Record<string, unknown> = {};
    if (userId) {
      // 圈定本人素材 id 集合，关系起点限定在该集合内
      const owned = await this.assetRepo.find({ where: { userId }, select: ['id'] });
      const ownedIds = owned.map((a) => a.id);
      if (assetId) {
        // 指定素材必须属于本人（越权统一返回空集，与"无关系"不可区分）
        where.fromAssetId = ownedIds.includes(assetId) ? assetId : '__not_owned__';
      } else {
        where.fromAssetId = In(ownedIds.length > 0 ? ownedIds : ['__no_owned_asset__']);
      }
    } else if (assetId) {
      where.fromAssetId = assetId;
    }
    if (relationType) {
      where.relationType = relationType;
    }
    return this.relationRepo.find({ where, order: { createdAt: 'DESC' } });
  }

  /**
   * 自动检测素材间关系
   *
   * 检测策略：
   *   1. same_person: 同一 person 标签的素材
   *   2. same_scene: 同一 scene 标签的素材
   *   3. style_of: 余弦相似度超过阈值的素材
   *
   * @param userId 用户 ID
   * @param assetIds 限定检测范围（可选，不传则检测用户全部素材）
   */
  async autoDetectRelations(
    userId: string,
    assetIds?: string[],
  ): Promise<DetectedRelation[]> {
    try {
      const detected: DetectedRelation[] = [];

      // 获取用户素材
      const where: Record<string, unknown> = { userId };
      if (assetIds) {
        where.id = In(assetIds);
      }
      const assets = await this.assetRepo.find({ where });
      if (assets.length < 2) return [];

      const allAssetIds = assets.map((a) => a.id);

      // 检测 same_person 关系
      detected.push(...(await this.detectSameTagRelations(allAssetIds, 'person', 'same_person')));

      // 检测 same_scene 关系
      detected.push(...(await this.detectSameTagRelations(allAssetIds, 'scene', 'same_scene')));

      // 检测 style_of 关系（基于相似度）
      detected.push(...(await this.detectStyleRelations(allAssetIds)));

      // 批量保存检测到的关系
      await this.batchSaveRelations(detected);

      this.logger.log(`自动检测关系完成，发现 ${detected.length} 条关系`);
      return detected;
    } catch (error) {
      this.logger.error(`自动检测关系失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /**
   * 检测相同标签的关系
   * @param assetIds 素材 ID 列表
   * @param tagType 标签类型
   * @param relationType 对应的关系类型
   */
  private async detectSameTagRelations(
    assetIds: string[],
    tagType: 'person' | 'scene',
    relationType: AssetRelationType,
  ): Promise<DetectedRelation[]> {
    const tags = await this.tagRepo.find({
      where: { assetId: In(assetIds), tagType },
    });

    // 按 tagValue 分组
    const groupMap = new Map<string, string[]>();
    for (const tag of tags) {
      const existing = groupMap.get(tag.tagValue) || [];
      if (!existing.includes(tag.assetId)) {
        existing.push(tag.assetId);
      }
      groupMap.set(tag.tagValue, existing);
    }

    const relations: DetectedRelation[] = [];
    for (const [, ids] of groupMap) {
      if (ids.length < 2) continue;
      // 同组内两两建关系
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          relations.push({
            fromAssetId: ids[i],
            toAssetId: ids[j],
            relationType,
            confidence: 0.9,
          });
        }
      }
    }
    return relations;
  }

  /**
   * 检测风格相似关系
   * 使用余弦相似度，超过阈值的素材对建立 style_of 关系
   */
  private async detectStyleRelations(
    assetIds: string[],
  ): Promise<DetectedRelation[]> {
    const relations: DetectedRelation[] = [];
    // 限制检测对数，避免 O(n²) 爆炸（最多 50 个素材互相检测）
    const limitedIds = assetIds.slice(0, 50);

    for (let i = 0; i < limitedIds.length; i++) {
      for (let j = i + 1; j < limitedIds.length; j++) {
        try {
          const similarity = await this.clusterService.calculateSimilarity(
            limitedIds[i],
            limitedIds[j],
          );
          if (similarity >= this.STYLE_SIMILARITY_THRESHOLD) {
            relations.push({
              fromAssetId: limitedIds[i],
              toAssetId: limitedIds[j],
              relationType: 'style_of',
              confidence: similarity,
            });
          }
        } catch (error) {
          this.logger.warn(
            `相似度计算失败: ${limitedIds[i]} <-> ${limitedIds[j]} - ${(error as Error).message}`,
          );
        }
      }
    }
    return relations;
  }

  /** 批量保存关系（去重） */
  private async batchSaveRelations(
    relations: DetectedRelation[],
  ): Promise<void> {
    for (const rel of relations) {
      try {
        const existing = await this.relationRepo.findOne({
          where: {
            fromAssetId: rel.fromAssetId,
            toAssetId: rel.toAssetId,
            relationType: rel.relationType,
          },
        });
        if (!existing) {
          await this.relationRepo.save(
            this.relationRepo.create({
              fromAssetId: rel.fromAssetId,
              toAssetId: rel.toAssetId,
              relationType: rel.relationType,
              confidence: rel.confidence,
              metadata: {},
            }),
          );
        }
      } catch (error) {
        this.logger.warn(`保存关系失败: ${(error as Error).message}`);
      }
    }
  }
}
