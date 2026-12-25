/**
 * 语义搜索服务
 *
 * 设计意图：
 *   1. LLM 意图识别 + 实体抽取：将自然语言查询转为结构化实体
 *      示例："小虎子跑了起来" → [{tagType:person, tagValue:小虎子}, {tagType:action, tagValue:跑}]
 *   2. 多维匹配：基于抽取的实体查询标签库，匹配相关素材
 *   3. 可解释性：返回匹配素材 + 匹配理由（哪些实体命中了哪些标签）
 *   4. 降级策略：LLM 调用失败时降级为关键词模糊匹配
 *
 * 信息时效：截至 2026-07-18
 */
import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, Like } from 'typeorm';
import { SmartAssetEntity } from '../entities/smart-asset.entity';
import { SmartAssetTagEntity, AssetTagType } from '../entities/smart-asset-tag.entity';
import { LLMRouterService } from '../../ai/services/llm-router.service';

/** 抽取的实体 */
export interface ExtractedEntity {
  tagType: AssetTagType;
  tagValue: string;
}

/** 语义搜索结果项 */
export interface SemanticSearchResultItem {
  asset: SmartAssetEntity;
  /** 匹配分数（0-1） */
  score: number;
  /** 匹配理由（可解释） */
  matchReasons: string[];
}

/** 语义搜索结果 */
export interface SemanticSearchResult {
  query: string;
  entities: ExtractedEntity[];
  results: SemanticSearchResultItem[];
  /** 识别耗时（毫秒） */
  duration: number;
}

/** 实体抽取 Prompt 模板 */
const EXTRACTION_PROMPT_TEMPLATE = `请从以下自然语言查询中提取实体信息，返回JSON格式。

查询：{query}

返回格式：
{{"entities":[{{"tagType":"person","tagValue":"小虎子"}},{{"tagType":"action","tagValue":"跑"}}]}}

标签维度：person/scene/action/prop/emotion/brand/time/light/composition/style/custom
只返回JSON，不要其他文字。`;

@Injectable()
export class AssetSearchService {
  private readonly logger = new Logger(AssetSearchService.name);

  constructor(
    @InjectRepository(SmartAssetEntity)
    private readonly assetRepo: Repository<SmartAssetEntity>,
    @InjectRepository(SmartAssetTagEntity)
    private readonly tagRepo: Repository<SmartAssetTagEntity>,
    private readonly llmRouter: LLMRouterService,
  ) {}

  /**
   * 语义搜索
   * @param query 自然语言查询
   * @param userId 用户 ID
   * @param limit 返回数量上限
   * @param type 素材类型过滤（可选）
   */
  async semanticSearch(
    query: string,
    userId: string,
    limit = 10,
    type?: 'image' | 'video',
  ): Promise<SemanticSearchResult> {
    const startTime = Date.now();
    try {
      // 1. LLM 抽取实体
      const entities = await this.extractEntities(query);
      this.logger.log(
        `实体抽取完成: ${query} → ${JSON.stringify(entities)}`,
      );

      // 2. 匹配素材
      const results = await this.matchAssets(entities, userId, limit, type);

      return {
        query,
        entities,
        results,
        duration: Date.now() - startTime,
      };
    } catch (error) {
      this.logger.error(
        `语义搜索失败: ${(error as Error).message}`,
        (error as Error).stack,
      );
      // 降级：关键词模糊匹配
      const fallbackResults = await this.fallbackSearch(query, userId, limit, type);
      return {
        query,
        entities: [],
        results: fallbackResults,
        duration: Date.now() - startTime,
      };
    }
  }

  /**
   * LLM 实体抽取
   * 降级策略：LLM 调用失败时返回空数组，由 fallbackSearch 处理
   */
  private async extractEntities(query: string): Promise<ExtractedEntity[]> {
    try {
      const prompt = EXTRACTION_PROMPT_TEMPLATE.replace('{query}', query);
      const result = await this.llmRouter.chat(prompt, {
        taskType: 'chat',
        strategy: 'low-cost',
        temperature: 0.1,
        timeout: 15000,
      });

      return this.parseExtractionResponse(result.content);
    } catch (error) {
      this.logger.warn(`LLM 实体抽取失败，降级为关键词匹配: ${(error as Error).message}`);
      return [];
    }
  }

  /** 解析 LLM 实体抽取响应 */
  private parseExtractionResponse(content: string): ExtractedEntity[] {
    try {
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (!jsonMatch) return [];
      const parsed = JSON.parse(jsonMatch[0]) as {
        entities?: Array<{ tagType: string; tagValue: string }>;
      };
      if (!parsed.entities || !Array.isArray(parsed.entities)) return [];

      const validTypes: AssetTagType[] = [
        'person', 'scene', 'action', 'prop', 'emotion',
        'brand', 'time', 'light', 'composition', 'style', 'custom',
      ];
      return parsed.entities
        .filter(
          (e) => validTypes.includes(e.tagType as AssetTagType) && e.tagValue,
        )
        .map((e) => ({
          tagType: e.tagType as AssetTagType,
          tagValue: e.tagValue,
        }));
    } catch (error) {
      this.logger.warn(`实体抽取响应解析失败: ${(error as Error).message}`);
      return [];
    }
  }

  /**
   * 基于实体匹配素材
   * 策略：每个实体查询标签库，命中即加分
   */
  private async matchAssets(
    entities: ExtractedEntity[],
    userId: string,
    limit: number,
    type?: 'image' | 'video',
  ): Promise<SemanticSearchResultItem[]> {
    if (entities.length === 0) {
      return this.fallbackSearch('', userId, limit, type);
    }

    // 按实体查询标签
    const tagValueList = entities.map((e) => e.tagValue);
    const tags = await this.tagRepo.find({
      where: { tagValue: In(tagValueList) },
    });

    // 按素材 ID 分组，计算匹配分数
    const assetScoreMap = new Map<
      string,
      { score: number; reasons: string[] }
    >();

    for (const tag of tags) {
      // 找到对应的实体
      const matchedEntity = entities.find(
        (e) =>
          e.tagValue === tag.tagValue &&
          (e.tagType === tag.tagType || e.tagType === 'custom'),
      );
      if (!matchedEntity) continue;

      // 校验素材属于该用户
      const asset = await this.assetRepo.findOne({
        where: { id: tag.assetId, userId },
      });
      if (!asset) continue;
      if (type && asset.type !== type) continue;

      const existing = assetScoreMap.get(tag.assetId) || {
        score: 0,
        reasons: [],
      };
      existing.score += 1;
      existing.reasons.push(
        `${matchedEntity.tagType}维度命中: "${matchedEntity.tagValue}"`,
      );
      assetScoreMap.set(tag.assetId, existing);
    }

    // 归一化分数（0-1）并排序
    const maxScore = Math.max(
      ...Array.from(assetScoreMap.values()).map((v) => v.score),
      1,
    );
    const results: SemanticSearchResultItem[] = [];
    for (const [assetId, { score, reasons }] of assetScoreMap) {
      const asset = await this.assetRepo.findOne({ where: { id: assetId } });
      if (asset) {
        results.push({
          asset,
          score: score / maxScore,
          matchReasons: reasons,
        });
      }
    }

    return results
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  /**
   * 降级搜索：关键词模糊匹配
   * 当 LLM 实体抽取失败时使用
   */
  private async fallbackSearch(
    query: string,
    userId: string,
    limit: number,
    type?: 'image' | 'video',
  ): Promise<SemanticSearchResultItem[]> {
    try {
      if (!query) {
        const where: Record<string, unknown> = { userId };
        if (type) where.type = type;
        const assets = await this.assetRepo.find({
          where,
          take: limit,
          order: { createdAt: 'DESC' },
        });
        return assets.map((asset) => ({
          asset,
          score: 0,
          matchReasons: ['降级匹配：按时间排序'],
        }));
      }

      // 标签模糊匹配
      const tags = await this.tagRepo.find({
        where: { tagValue: Like(`%${query}%`) },
      });
      const assetIds = [...new Set(tags.map((t) => t.assetId))];
      const results: SemanticSearchResultItem[] = [];
      for (const assetId of assetIds.slice(0, limit)) {
        const asset = await this.assetRepo.findOne({
          where: { id: assetId, userId },
        });
        if (asset && (!type || asset.type === type)) {
          results.push({
            asset,
            score: 0.5,
            matchReasons: [`关键词模糊匹配: "${query}"`],
          });
        }
      }
      return results;
    } catch (error) {
      this.logger.error(`降级搜索失败: ${(error as Error).message}`);
      return [];
    }
  }
}
