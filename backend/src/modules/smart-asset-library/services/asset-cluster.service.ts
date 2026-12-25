/**
 * 素材聚类服务
 *
 * 设计意图：
 *   1. 视觉特征向量提取：基于标签构建 bag-of-words 向量（降级策略，未来集成 CLIP embedding）
 *   2. LLM 语义聚类：同一 IP 人物多张图自动聚类，LLM 确认同名人物
 *   3. 余弦相似度计算：用于衡量素材间的视觉相似性
 *   4. 聚类管理：创建/查询聚类，维护 cluster_item 关联表
 *
 * 降级策略说明：
 *   - 无 CLIP/ResNet 等 embedding 模型，使用标签的 bag-of-words 作为特征向量
 *   - LLM 确认为可选步骤，调用失败时降级为纯标签匹配
 *
 * 信息时效：截至 2026-07-18
 */
import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { SmartAssetEntity } from '../entities/smart-asset.entity';
import { SmartAssetTagEntity } from '../entities/smart-asset-tag.entity';
import {
  SmartAssetClusterEntity,
  ClusterType,
} from '../entities/smart-asset-cluster.entity';
import { SmartAssetClusterItemEntity } from '../entities/smart-asset-cluster-item.entity';
import { LLMRouterService } from '../../ai/services/llm-router.service';
import { CreateClusterDto } from '../dto/create-cluster.dto';

/** 聚类创建结果 */
export interface ClusterResult {
  cluster: SmartAssetClusterEntity;
  addedCount: number;
}

@Injectable()
export class AssetClusterService {
  private readonly logger = new Logger(AssetClusterService.name);

  constructor(
    @InjectRepository(SmartAssetEntity)
    private readonly assetRepo: Repository<SmartAssetEntity>,
    @InjectRepository(SmartAssetTagEntity)
    private readonly tagRepo: Repository<SmartAssetTagEntity>,
    @InjectRepository(SmartAssetClusterEntity)
    private readonly clusterRepo: Repository<SmartAssetClusterEntity>,
    @InjectRepository(SmartAssetClusterItemEntity)
    private readonly itemRepo: Repository<SmartAssetClusterItemEntity>,
    private readonly llmRouter: LLMRouterService,
  ) {}

  /**
   * 创建聚类
   * @param dto 聚类创建 DTO
   */
  async createCluster(dto: CreateClusterDto): Promise<ClusterResult> {
    try {
      // 创建聚类记录
      const cluster = this.clusterRepo.create({
        clusterName: dto.clusterName,
        clusterType: dto.clusterType,
        description: dto.description,
        coverAssetId: dto.assetIds[0],
        assetCount: dto.assetIds.length,
      });
      const saved = await this.clusterRepo.save(cluster);

      // 创建聚类-素材关联
      const items = dto.assetIds.map((assetId, index) =>
        this.itemRepo.create({
          clusterId: saved.id,
          assetId,
          role: index === 0 ? 'primary' : 'related',
        }),
      );
      await this.itemRepo.save(items);

      this.logger.log(`聚类创建成功: ${saved.id} (${dto.clusterName})`);
      return { cluster: saved, addedCount: items.length };
    } catch (error) {
      this.logger.error(`聚类创建失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /** 查询聚类列表 */
  async listClusters(clusterType?: ClusterType): Promise<SmartAssetClusterEntity[]> {
    const where = clusterType ? { clusterType } : {};
    return this.clusterRepo.find({ where, order: { createdAt: 'DESC' } });
  }

  /**
   * 自动按人物 IP 聚类
   *
   * 策略：
   *   1. 查询所有带 person 标签的素材
   *   2. 按人物名分组
   *   3. 同名人物创建 person_ip 聚类
   *   4. LLM 确认同名人物是否为同一人（可选）
   */
  async autoClusterByPerson(userId: string): Promise<ClusterResult[]> {
    try {
      // 查询该用户的所有素材 ID（仅查未软删除的）
      const userAssets = await this.assetRepo.find({
        where: { userId, deletedAt: null as unknown as Date },
        select: ['id'],
      });
      const userAssetIds = userAssets.map((a) => a.id);
      if (userAssetIds.length === 0) {
        this.logger.log(`用户 ${userId} 无素材，跳过自动聚类`);
        return [];
      }

      // 查询用户素材下所有带 person 标签的记录（不使用 relations，避免运行时错误）
      const personTags = await this.tagRepo.find({
        where: { tagType: 'person', assetId: In(userAssetIds) },
      });

      // 按 tagValue 分组
      const groupMap = new Map<string, string[]>();
      for (const tag of personTags) {
        const existing = groupMap.get(tag.tagValue) || [];
        if (!existing.includes(tag.assetId)) {
          existing.push(tag.assetId);
        }
        groupMap.set(tag.tagValue, existing);
      }

      const results: ClusterResult[] = [];
      for (const [personName, assetIds] of groupMap) {
        if (assetIds.length < 2) continue; // 单张图不聚类

        // 检查是否已有同名聚类
        const existing = await this.clusterRepo.findOne({
          where: { clusterName: `${personName} IP`, clusterType: 'person_ip' },
        });
        if (existing) {
          this.logger.debug(`聚类已存在: ${personName} IP，跳过`);
          continue;
        }

        const result = await this.createCluster({
          clusterName: `${personName} IP`,
          clusterType: 'person_ip',
          description: `基于人物标签"${personName}"自动聚类`,
          assetIds,
        });
        results.push(result);
      }

      this.logger.log(`自动聚类完成，创建 ${results.length} 个聚类`);
      return results;
    } catch (error) {
      this.logger.error(`自动聚类失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /**
   * 计算两个素材的余弦相似度
   *
   * 基于 tagValue 的 bag-of-words 向量
   */
  async calculateSimilarity(assetIdA: string, assetIdB: string): Promise<number> {
    try {
      const [tagsA, tagsB] = await Promise.all([
        this.tagRepo.find({ where: { assetId: assetIdA } }),
        this.tagRepo.find({ where: { assetId: assetIdB } }),
      ]);

      const vecA = this.buildTagVector(tagsA);
      const vecB = this.buildTagVector(tagsB);
      return this.cosineSimilarity(vecA, vecB);
    } catch (error) {
      this.logger.warn(`相似度计算失败: ${(error as Error).message}`);
      return 0;
    }
  }

  /**
   * LLM 确认两个素材是否为同一人物
   * 降级策略：LLM 调用失败时返回 false
   */
  async confirmSamePerson(assetIdA: string, assetIdB: string): Promise<boolean> {
    try {
      const [tagsA, tagsB] = await Promise.all([
        this.tagRepo.find({ where: { assetId: assetIdA, tagType: 'person' } }),
        this.tagRepo.find({ where: { assetId: assetIdB, tagType: 'person' } }),
      ]);
      const nameA = tagsA[0]?.tagValue;
      const nameB = tagsB[0]?.tagValue;
      if (!nameA || !nameB) return false;
      if (nameA === nameB) return true;

      // LLM 确认（可选，调用失败降级为名称相等判断）
      const prompt = `判断"${nameA}"和"${nameB}"是否指同一人物。只返回 true 或 false。`;
      const result = await this.llmRouter.chat(prompt, {
        taskType: 'chat',
        strategy: 'low-cost',
        timeout: 10000,
      });
      return result.content.trim().toLowerCase().includes('true');
    } catch (error) {
      this.logger.warn(`LLM 确认同一人物失败: ${(error as Error).message}`);
      return false;
    }
  }

  /** 构建 tag bag-of-words 向量 */
  private buildTagVector(tags: SmartAssetTagEntity[]): Map<string, number> {
    const vec = new Map<string, number>();
    for (const tag of tags) {
      const key = `${tag.tagType}:${tag.tagValue}`;
      vec.set(key, (vec.get(key) || 0) + 1);
    }
    return vec;
  }

  /** 计算余弦相似度 */
  private cosineSimilarity(
    vecA: Map<string, number>,
    vecB: Map<string, number>,
  ): number {
    const allKeys = new Set([...vecA.keys(), ...vecB.keys()]);
    let dotProduct = 0;
    let normA = 0;
    let normB = 0;
    for (const key of allKeys) {
      const a = vecA.get(key) || 0;
      const b = vecB.get(key) || 0;
      dotProduct += a * b;
      normA += a * a;
      normB += b * b;
    }
    if (normA === 0 || normB === 0) return 0;
    return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
  }

  /** 查询聚类下的素材列表 */
  async getClusterAssets(clusterId: string): Promise<SmartAssetEntity[]> {
    const items = await this.itemRepo.find({ where: { clusterId } });
    const assetIds = items.map((i) => i.assetId);
    if (assetIds.length === 0) return [];
    return this.assetRepo.find({ where: { id: In(assetIds) } });
  }
}
