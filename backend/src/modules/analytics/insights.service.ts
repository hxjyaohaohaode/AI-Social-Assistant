import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DataTrackingRecordEntity } from './data-tracking-record.entity';
import { TopicPlannerService } from '../topic-planner/topic-planner.service';
import { LLMRouterService } from '../ai/services/llm-router.service';

/**
 * 洞察项结构
 */
export interface InsightItem {
  type: 'hot_content' | 'hot_topic' | 'best_publish_time' | 'best_platform';
  title: string;
  description: string;
  sourceContentId?: string;
  sourceContentTitle?: string;
  expectedPlays?: number;
  platform?: string;
  insightReason: string;
}

/**
 * 数据洞察生成服务
 *
 * 设计意图：
 *   实现 Task 8.1「数据分析产出洞察推送到选题策划」，
 *   定期分析最近 7 天的追踪数据，识别以下模式：
 *   1. 热门内容：播放量 > 平均值 1.5 倍
 *   2. 热门话题：基于内容标题的关键词聚类
 *   3. 最佳发布时间：按发布小时分桶计算平均播放量
 *   4. 最佳平台：按平台聚合播放量与互动率
 *
 *   洞察产出后自动调用 TopicPlannerService.createTopicFromInsight，
 *   将"热门内容"类洞察转化为可执行的选题建议（source='data_insight'）。
 *
 * 调度策略：
 *   每 6 小时执行一次洞察生成，避免过于频繁浪费算力
 */
@Injectable()
export class InsightsService {
  private readonly logger = new Logger(InsightsService.name);

  /** 系统用户 ID，用于自动生成的洞察选题归属 */
  private static readonly SYSTEM_USER_ID = 'system-insights';

  constructor(
    @InjectRepository(DataTrackingRecordEntity)
    private readonly trackingRepo: Repository<DataTrackingRecordEntity>,
    private readonly topicPlannerService: TopicPlannerService,
    private readonly llmRouter: LLMRouterService,
  ) {}

  /**
   * 每 6 小时生成一次数据洞察并自动推送选题建议
   *
   * Cron 表达式：每 6 小时整点执行一次（0 0,6,12,18 * * *）
   */
  @Cron(CronExpression.EVERY_6_HOURS)
  async runScheduledInsightGeneration(): Promise<void> {
    this.logger.log('启动定时数据洞察生成任务');
    try {
      const insights = await this.generateInsights();
      this.logger.log(`数据洞察生成完成: 共 ${insights.length} 条洞察`);

      // 自动推送热门内容洞察为选题建议
      const hotContentInsights = insights.filter((i) => i.type === 'hot_content');
      let pushed = 0;
      for (const insight of hotContentInsights) {
        try {
          const topic = await this.createTopicFromInsight(insight);
          if (topic) pushed++;
        } catch (err) {
          this.logger.warn(
            `推送洞察选题失败: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }
      this.logger.log(`数据洞察选题推送完成: ${pushed}/${hotContentInsights.length} 条已生成`);
    } catch (error) {
      this.logger.error(
        `定时洞察生成任务执行失败: ${(error as Error).message}`,
        (error as Error).stack,
      );
    }
  }

  /**
   * 生成数据洞察
   *
   * 分析最近 7 天的追踪数据，产出四类洞察：
   *   1. hot_content: 热门内容（播放量 > 平均值 1.5 倍）
   *   2. hot_topic: 热门话题（基于标题关键词聚类）
   *   3. best_publish_time: 最佳发布时间
   *   4. best_platform: 最佳平台
   */
  async generateInsights(days = 7): Promise<InsightItem[]> {
    try {
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const allRecords = await this.trackingRepo
        .createQueryBuilder('t')
        .where('t.publishedAt >= :startDate', { startDate })
        .orderBy('t.metrics.plays', 'DESC')
        .getMany();

      // P0-09: 显式过滤 source='mock' 的记录，绝不基于伪造数据生成洞察
      const mockFilteredPlatforms = new Set<string>();
      const records = allRecords.filter((r) => {
        if (r.source === 'mock') {
          mockFilteredPlatforms.add(r.platform);
          return false;
        }
        return true;
      });

      if (mockFilteredPlatforms.size > 0) {
        this.logger.warn(
          `洞察生成: 已过滤 ${allRecords.length - records.length} 条 mock 源记录，受影响平台: ${Array.from(mockFilteredPlatforms).join(', ')}`,
        );
      }

      if (records.length === 0) {
        this.logger.debug('最近无有效追踪数据（已过滤 mock），跳过洞察生成');
        return [];
      }

      const insights: InsightItem[] = [];

      // 1. 识别热门内容
      const avgPlays = this.calculateAvgPlays(records);
      const hotContents = records.filter(
        (r) => (r.metrics.plays ?? 0) > avgPlays * 1.5,
      );
      for (const content of hotContents.slice(0, 5)) {
        insights.push({
          type: 'hot_content',
          title: `复制爆款：${content.contentTitle ?? '未命名内容'}`,
          description: `基于近 ${days} 天数据，该内容播放量 ${(content.metrics.plays ?? 0).toLocaleString()}，超出均值 ${(((content.metrics.plays ?? 0) / Math.max(avgPlays, 1) - 1) * 100).toFixed(0)}%。建议围绕相同主题创作衍生内容，复用爆款结构。`,
          sourceContentId: content.contentId,
          sourceContentTitle: content.contentTitle ?? undefined,
          expectedPlays: Math.floor((content.metrics.plays ?? 0) * 0.7),
          platform: content.platform,
          insightReason: `播放量 ${content.metrics.plays ?? 0} 高于均值 ${avgPlays.toFixed(0)} 的 1.5 倍`,
        });
      }

      // 2. 识别热门话题（关键词聚类）
      const topicInsights = this.identifyHotTopics(records);
      insights.push(...topicInsights);

      // 3. 识别最佳发布时间
      const bestTimeInsight = this.identifyBestPublishTime(records);
      if (bestTimeInsight) insights.push(bestTimeInsight);

      // 4. 识别最佳平台
      const bestPlatformInsight = this.identifyBestPlatform(records);
      if (bestPlatformInsight) insights.push(bestPlatformInsight);

      // 5. 调用 LLM 增强洞察描述（可选，失败降级）
      await this.enrichInsightsWithLLM(insights).catch((err) => {
        this.logger.warn(`LLM 增强洞察失败，使用原始描述: ${err instanceof Error ? err.message : String(err)}`);
      });

      return insights;
    } catch (error) {
      this.logger.error(
        `生成数据洞察失败: ${(error as Error).message}`,
        (error as Error).stack,
      );
      throw error;
    }
  }

  /**
   * 将热门内容洞察转化为选题建议
   * 调用 TopicPlannerService.createTopicFromInsight 创建选题
   */
  private async createTopicFromInsight(
    insight: InsightItem,
  ): Promise<unknown> {
    if (!insight.sourceContentId) {
      this.logger.debug(`洞察 ${insight.title} 无 sourceContentId，跳过`);
      return null;
    }

    // 提取关键词（简单分词，后续可替换为更复杂的关键词提取算法）
    const keywords = this.extractKeywords(insight.sourceContentTitle ?? insight.title);

    return this.topicPlannerService.createTopicFromInsight(
      InsightsService.SYSTEM_USER_ID,
      {
        title: insight.title.slice(0, 50),
        description: insight.description,
        platform: insight.platform ?? 'douyin',
        contentFormat: 'short_video',
        expectedEffect: 8,
        difficulty: 4,
        differentiation: `基于爆款内容「${insight.sourceContentTitle ?? ''}」的差异化二次创作`,
        targetAudience: '与原爆款内容相同的受众群体',
        keywords,
        trafficLevel: 'high',
        aiReason: insight.insightReason,
        insightMeta: {
          sourceContentId: insight.sourceContentId,
          sourceContentTitle: insight.sourceContentTitle,
          expectedPlays: insight.expectedPlays,
          insightReason: insight.insightReason,
        },
      },
    );
  }

  /**
   * 计算平均播放量
   */
  private calculateAvgPlays(records: DataTrackingRecordEntity[]): number {
    if (records.length === 0) return 0;
    const total = records.reduce((sum, r) => sum + (r.metrics.plays ?? 0), 0);
    return total / records.length;
  }

  /**
   * 识别热门话题（基于内容标题的关键词频率）
   *
   * 简化实现：对标题进行 2-4 字滑窗分词，统计高频词
   * TODO: 后续可接入专业分词库（如 jieba）或调用 LLM 提取关键词
   */
  private identifyHotTopics(records: DataTrackingRecordEntity[]): InsightItem[] {
    const keywordCount = new Map<string, number>();
    const keywordMetrics = new Map<string, { plays: number; count: number }>();

    for (const r of records) {
      const title = r.contentTitle ?? '';
      if (!title) continue;
      // 简单 2-3 字滑窗分词
      for (let len = 2; len <= 3; len++) {
        for (let i = 0; i <= title.length - len; i++) {
          const word = title.slice(i, i + len);
          if (this.isCommonWord(word)) continue;
          keywordCount.set(word, (keywordCount.get(word) ?? 0) + 1);
          const metrics = keywordMetrics.get(word) ?? { plays: 0, count: 0 };
          metrics.plays += r.metrics.plays ?? 0;
          metrics.count += 1;
          keywordMetrics.set(word, metrics);
        }
      }
    }

    // 筛选出现 >= 2 次且总播放量 TOP 3 的关键词
    const candidates = Array.from(keywordCount.entries())
      .filter(([, count]) => count >= 2)
      .map(([word, count]) => ({
        word,
        count,
        avgPlays: (keywordMetrics.get(word)?.plays ?? 0) / count,
      }))
      .sort((a, b) => b.avgPlays - a.avgPlays)
      .slice(0, 3);

    return candidates.map((c) => ({
      type: 'hot_topic' as const,
      title: `话题「${c.word}」持续走高`,
      description: `关键词「${c.word}」在近 7 天内容中出现 ${c.count} 次，平均播放量 ${c.avgPlays.toFixed(0)}。建议围绕该话题深化创作。`,
      insightReason: `关键词出现 ${c.count} 次，平均播放 ${c.avgPlays.toFixed(0)}`,
    }));
  }

  /**
   * 识别最佳发布时间（按小时分桶）
   */
  private identifyBestPublishTime(
    records: DataTrackingRecordEntity[],
  ): InsightItem | null {
    const hourlyBuckets = new Map<number, { plays: number; count: number }>();
    for (const r of records) {
      if (!r.publishedAt) continue;
      const hour = r.publishedAt.getHours();
      const bucket = hourlyBuckets.get(hour) ?? { plays: 0, count: 0 };
      bucket.plays += r.metrics.plays ?? 0;
      bucket.count += 1;
      hourlyBuckets.set(hour, bucket);
    }

    if (hourlyBuckets.size === 0) return null;

    let bestHour = -1;
    let bestAvgPlays = 0;
    for (const [hour, b] of hourlyBuckets.entries()) {
      const avg = b.plays / Math.max(b.count, 1);
      if (avg > bestAvgPlays) {
        bestAvgPlays = avg;
        bestHour = hour;
      }
    }

    if (bestHour < 0) return null;

    return {
      type: 'best_publish_time',
      title: `最佳发布时间：${bestHour}:00-${bestHour + 1}:00`,
      description: `近 7 天数据显示，${bestHour}:00-${bestHour + 1}:00 时段发布的内容平均播放量最高（${bestAvgPlays.toFixed(0)}），建议优先在该时段发布。`,
      insightReason: `${bestHour}:00 时段平均播放 ${bestAvgPlays.toFixed(0)}`,
    };
  }

  /**
   * 识别最佳平台（按平台聚合播放与互动）
   */
  private identifyBestPlatform(
    records: DataTrackingRecordEntity[],
  ): InsightItem | null {
    const platformBuckets = new Map<
      string,
      { plays: number; engagement: number; count: number }
    >();
    for (const r of records) {
      const bucket = platformBuckets.get(r.platform) ?? {
        plays: 0,
        engagement: 0,
        count: 0,
      };
      bucket.plays += r.metrics.plays ?? 0;
      bucket.engagement +=
        (r.metrics.likes ?? 0) +
        (r.metrics.comments ?? 0) +
        (r.metrics.shares ?? 0) +
        (r.metrics.saves ?? 0);
      bucket.count += 1;
      platformBuckets.set(r.platform, bucket);
    }

    if (platformBuckets.size === 0) return null;

    let bestPlatform = '';
    let bestScore = 0;
    for (const [platform, b] of platformBuckets.entries()) {
      // 综合评分 = 平均播放 + 平均互动 / 100
      const score = b.plays / Math.max(b.count, 1) + b.engagement / Math.max(b.count, 1) / 100;
      if (score > bestScore) {
        bestScore = score;
        bestPlatform = platform;
      }
    }

    if (!bestPlatform) return null;

    const platformLabel = this.getPlatformLabel(bestPlatform);
    return {
      type: 'best_platform',
      title: `最佳平台：${platformLabel}`,
      description: `近 7 天数据显示，${platformLabel} 平台的综合表现（播放+互动）最优，建议加大该平台内容投入。`,
      platform: bestPlatform,
      insightReason: `${platformLabel} 综合评分 ${bestScore.toFixed(0)}`,
    };
  }

  /**
   * 调用 LLM 增强洞察描述
   * 失败时不影响主流程，洞察使用原始描述
   */
  private async enrichInsightsWithLLM(insights: InsightItem[]): Promise<void> {
    if (insights.length === 0) return;

    const prompt = `你是内容运营专家。基于以下数据洞察，为每条洞察生成更精炼的"运营建议"描述（30 字以内）。

洞察列表：
${insights.map((i, idx) => `${idx + 1}. [${i.type}] ${i.title} - ${i.insightReason}`).join('\n')}

请按以下 JSON 数组格式输出（顺序与输入一致）：
[{"description":"精炼运营建议"}]
只输出 JSON，不要其他内容。`;

    try {
      const { content } = await this.llmRouter.chat(prompt, {
        tier: 'flash',
        maxTokens: 500,
      });
      const jsonMatch = content.match(/\[[\s\S]*\]/);
      if (!jsonMatch) return;

      const parsed = JSON.parse(jsonMatch[0]);
      if (!Array.isArray(parsed)) return;

      insights.forEach((insight, idx) => {
        const enriched = parsed[idx];
        if (enriched && typeof enriched.description === 'string' && enriched.description.trim()) {
          insight.description = enriched.description.trim();
        }
      });
    } catch (err) {
      this.logger.debug(
        `LLM 增强失败，使用原始描述: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * 简单关键词提取（从标题中提取 2-4 字关键词）
   */
  private extractKeywords(title: string): string[] {
    const keywords = new Set<string>();
    for (let len = 2; len <= 4; len++) {
      for (let i = 0; i <= title.length - len; i++) {
        const word = title.slice(i, i + len);
        if (!this.isCommonWord(word)) {
          keywords.add(word);
        }
      }
    }
    return Array.from(keywords).slice(0, 5);
  }

  /**
   * 常见停用词判断（简化版）
   */
  private isCommonWord(word: string): boolean {
    const commonWords = ['的', '了', '是', '在', '和', '与', '或', '一个', '可以', '这个', '那个'];
    return commonWords.includes(word) || /^\d+$/.test(word) || /^\s+$/.test(word);
  }

  private getPlatformLabel(platform: string): string {
    const labels: Record<string, string> = {
      douyin: '抖音',
      xiaohongshu: '小红书',
      wechat_channel: '微信视频号',
      bilibili: 'B站',
    };
    return labels[platform] ?? platform;
  }
}
