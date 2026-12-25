import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { Cron, CronExpression } from '@nestjs/schedule';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { ConfigService } from '@nestjs/config';
import { ContentEntity } from '../content/entities/content.entity';
import { ContentStatEntity } from '../content/entities/content-stat.entity';
import { PublishRecordEntity } from '../publish/entities/publish-record.entity';
import { PlatformAccountEntity } from '../matrix/entities/platform-account.entity';
import { TopicEntity } from '../topic-planner/topic.entity';
import { MatrixService } from '../matrix/matrix.service';
import { LLMRouterService } from '../ai/services/llm-router.service';
import { NotificationService } from '../notification/notification.service';

/** 单次回收的数据项 */
interface CollectedDataItem {
  contentId: string;
  platform: string;
  platformContentId: string;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  engagementRate: number;
  completionRate?: number;
  followerGain?: number;
  collectedAt: Date;
}

/** 回收汇总报告 */
export interface FeedbackReport {
  totalItems: number;
  platforms: Record<string, number>;
  totalViews: number;
  totalLikes: number;
  totalComments: number;
  totalShares: number;
  avgEngagementRate: number;
  topContent: Array<{ contentId: string; title: string; views: number; engagementRate: number }>;
  anomalies: Array<{ contentId: string; issue: string; severity: 'low' | 'medium' | 'high' }>;
  recommendations: string[];
  /**
   * 闭环流程最后完成的阶段索引（0-5）
   * 0=数据采集 1=AI分析 2=智能创作 3=自动发布 4=数据回收 5=策略优化
   * 前端 PipelinePanel 据此动态渲染 current，避免写死
   */
  lastStage: number;
}

@Injectable()
export class FeedbackLoopService {
  private readonly logger = new Logger(FeedbackLoopService.name);

  constructor(
    @InjectRepository(ContentEntity)
    private readonly contentRepo: Repository<ContentEntity>,
    @InjectRepository(ContentStatEntity)
    private readonly statRepo: Repository<ContentStatEntity>,
    @InjectRepository(PublishRecordEntity)
    private readonly recordRepo: Repository<PublishRecordEntity>,
    @InjectRepository(PlatformAccountEntity)
    private readonly accountRepo: Repository<PlatformAccountEntity>,
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
    private readonly matrixService: MatrixService,
    private readonly llmRouter: LLMRouterService,
    private readonly notificationService: NotificationService,
    // Task 4.1 主闭环：反馈汇聚 → 选题回哺需要 TopicEntity 仓库
    @InjectRepository(TopicEntity)
    private readonly topicRepo: Repository<TopicEntity>,
  ) { }

  // ==================== 定时回收任务 ====================

  /** 每30分钟自动回收一次数据 */
  @Cron(CronExpression.EVERY_30_MINUTES)
  async scheduledCollection(): Promise<void> {
    this.logger.log('⏰ 定时数据回收任务触发');
    try {
      const report = await this.collectAllPlatforms();
      this.logger.log(`数据回收完成: ${report.totalItems}条内容, 总播放${report.totalViews}`);
      if (report.anomalies.length > 0) {
        await this.notificationService.sendSystemAlert(
          `数据异常检测`,
          `发现${report.anomalies.length}个异常内容项需要关注`,
        );
      }
    } catch (error) {
      this.logger.error(`定时回收失败: ${(error as Error).message}`);
    }
  }

  /** 每日凌晨3点生成完整日报 */
  @Cron('0 3 * * *')
  async dailyReport(date?: string): Promise<FeedbackReport> {
    this.logger.log(`[REPORT] 每日数据回收日报生成, date=${date ?? 'today'}`);
    const report = await this.collectAllPlatforms(undefined, date ? { start: date, end: date } : undefined);
    // 生成 AI 分析报告
    const aiInsights = await this.generateAiInsights(report);
    await this.notificationService.sendSystemAlert(
      '[REPORT] 每日数据回收日报',
      `昨日回收${report.totalItems}条内容\n总播放: ${report.totalViews}\n平均互动率: ${(report.avgEngagementRate * 100).toFixed(2)}%\n\nAI 洞察:\n${aiInsights}`,
    );
    return report;
  }

  // ==================== 核心回收逻辑 ====================

  /**
   * 回收所有平台数据
   * @param platforms 可选，限定要回收的平台列表；未传则回收全部已发布记录
   * @param dateRange 可选，按发布时间过滤记录的时间窗口（ISO 字符串）
   */
  async collectAllPlatforms(
    platforms?: string[],
    dateRange?: { start: string; end: string },
  ): Promise<FeedbackReport> {
    const where: Record<string, unknown> = { status: 'published' };
    if (platforms && platforms.length > 0) {
      where.platform = In(platforms);
    }
    // 2026-08-22 幽灵列清理：publish_records 不再携带 content 关系，
    // 标题改按 contentId 批量查 contents 表补齐
    const publishedRecords = await this.recordRepo.find({ where });

    // 按时间窗口进一步过滤（publishedAt 为 Date 类型）
    const filteredByDate = dateRange
      ? publishedRecords.filter((r) => {
        if (!r.publishedAt) return false;
        const t = r.publishedAt.getTime();
        const start = new Date(dateRange.start).getTime();
        const end = new Date(dateRange.end).getTime();
        return t >= start && t <= end;
      })
      : publishedRecords;

    if (filteredByDate.length === 0) {
      // 已有发布记录但无符合时间窗口的数据：阶段 3（自动发布已完成）
      // 完全没有发布记录：阶段 0（数据采集阶段）
      const stage = publishedRecords.length > 0 ? 3 : 0;
      return { totalItems: 0, platforms: {}, totalViews: 0, totalLikes: 0, totalComments: 0, totalShares: 0, avgEngagementRate: 0, topContent: [], anomalies: [], recommendations: [], lastStage: stage };
    }

    const allItems: CollectedDataItem[] = [];
    const anomalies: FeedbackReport['anomalies'] = [];

    for (const record of filteredByDate) {
      if (!record.platformPostId) continue;

      try {
        const account = await this.accountRepo.findOne({ where: { id: record.accountId } });
        if (!account) continue;

        const data = await this.collectFromPlatform(record, account);

        // 更新统计
        await this.statRepo.update(
          { contentId: record.contentId },
          {
            views: data.views,
            likes: data.likes,
            comments: data.comments,
            shares: data.shares,
            saves: data.saves,
            engagementRate: data.engagementRate,
            completionRate: data.completionRate,
            lastCollectedAt: new Date(),
          },
        );

        // 异常检测
        const anomaly = this.detectAnomalies(record, data);
        if (anomaly) anomalies.push(anomaly);

        allItems.push(data);
      } catch (err) {
        this.logger.warn(`回收内容 ${record.contentId} 数据失败: ${(err as Error).message}`);
      }
    }

    // 汇总
    const platformCounts: Record<string, number> = {};
    for (const item of allItems) {
      platformCounts[item.platform] = (platformCounts[item.platform] || 0) + 1;
    }

    const topContent = allItems
      .sort((a, b) => b.views - a.views)
      .slice(0, 10)
      .map((item) => ({
        contentId: item.contentId,
        title: '', // 后续关联填充
        views: item.views,
        engagementRate: item.engagementRate,
      }));

    // 补充标题（2026-08-22：按 contentId 批量查询，替代已移除的 content 关系）
    const titleIds = [...new Set(topContent.map((tc) => tc.contentId))];
    const titleRows = titleIds.length
      ? await this.contentRepo.find({ where: { id: In(titleIds) }, select: ['id', 'title'] })
      : [];
    const titleById = new Map(titleRows.map((c) => [c.id, c.title]));
    for (const tc of topContent) {
      tc.title = titleById.get(tc.contentId) || tc.contentId;
    }

    const recommendations = await this.generateRecommendations(allItems, anomalies);

    /**
     * 基于 totalItems 和 recommendations 推算 lastStage
     * - totalItems > 0 表示数据回收已完成 → 至少阶段 4
     * - recommendations.length > 0 表示策略优化已完成 → 阶段 5
     * - 前四步（采集/分析/创作/发布）默认视为已完成（有发布记录才会进入此分支）
     */
    const lastStage = recommendations.length > 0 ? 5 : 4;

    return {
      totalItems: allItems.length,
      platforms: platformCounts,
      totalViews: allItems.reduce((s, i) => s + i.views, 0),
      totalLikes: allItems.reduce((s, i) => s + i.likes, 0),
      totalComments: allItems.reduce((s, i) => s + i.comments, 0),
      totalShares: allItems.reduce((s, i) => s + i.shares, 0),
      avgEngagementRate: allItems.length > 0
        ? allItems.reduce((s, i) => s + i.engagementRate, 0) / allItems.length
        : 0,
      topContent,
      anomalies,
      recommendations,
      lastStage,
    };
  }

  /** 从单个平台回收数据 */
  private async collectFromPlatform(
    record: PublishRecordEntity,
    account: PlatformAccountEntity,
  ): Promise<CollectedDataItem> {
    switch (record.platform) {
      case 'douyin':
        return this.collectDouyinData(record, account);
      case 'xiaohongshu':
        return this.collectXhsData(record, account);
      case 'wechat_channel':
        return this.collectWechatData(record, account);
      default:
        throw new Error(`不支持的平台: ${record.platform}`);
    }
  }

  /** 抖音数据回收（官方 API） */
  private async collectDouyinData(
    record: PublishRecordEntity,
    account: PlatformAccountEntity,
  ): Promise<CollectedDataItem> {
    const accessToken = this.matrixService.decryptToken(account.accessToken || '');
    if (!accessToken) throw new Error('缺少抖音 accessToken');

    const result = await firstValueFrom(
      this.httpService.get('https://open.douyin.com/api/douyin/v1/video/data/', {
        params: {
          item_ids: [record.platformPostId],
        },
        headers: { Authorization: `Bearer ${accessToken}` },
        timeout: 15000,
      }),
    );

    const videoData = result.data?.data?.list?.[0] || {};

    return {
      contentId: record.contentId,
      platform: 'douyin',
      platformContentId: record.platformPostId,
      views: videoData.play_count || videoData.statistics?.play_count || 0,
      likes: videoData.digg_count || videoData.statistics?.digg_count || 0,
      comments: videoData.comment_count || videoData.statistics?.comment_count || 0,
      shares: videoData.share_count || videoData.statistics?.share_count || 0,
      saves: videoData.collect_count || 0,
      engagementRate: this.calcEngagement(videoData),
      completionRate: videoData.finish_rate || videoData.statistics?.finish_rate || 0,
      collectedAt: new Date(),
    };
  }

  /** 小红书数据回收（MCP + 手动） */
  private async collectXhsData(
    record: PublishRecordEntity,
    account: PlatformAccountEntity,
  ): Promise<CollectedDataItem> {
    // XHS 有限 API — 尝试 MCP，失败则返回估算
    try {
      const mcpUrl = this.configService.get('XHS_MCP_URL', 'http://xhs-mcp:18060');
      const result = await firstValueFrom(
        this.httpService.post(`${mcpUrl}/tools/call`, {
          name: 'get_note_stats',
          arguments: { note_id: record.platformPostId },
        }, { timeout: 10000 }),
      );

      const data = result.data?.content?.[0]?.text
        ? JSON.parse(result.data.content[0].text)
        : {};

      return {
        contentId: record.contentId,
        platform: 'xiaohongshu',
        platformContentId: record.platformPostId,
        views: data.views || data.view_count || 0,
        likes: data.likes || data.liked_count || 0,
        comments: data.comments || data.comment_count || 0,
        shares: data.shares || data.share_count || 0,
        saves: data.collects || data.favorited_count || 0,
        engagementRate: data.engagement_rate || 0,
        collectedAt: new Date(),
      };
    } catch {
      // 降级：使用本地估算
      return {
        contentId: record.contentId,
        platform: 'xiaohongshu',
        platformContentId: record.platformPostId,
        views: 0, likes: 0, comments: 0, shares: 0, saves: 0,
        engagementRate: 0,
        collectedAt: new Date(),
      };
    }
  }

  /** 视频号数据回收（限企业微信可回收） */
  private async collectWechatData(
    record: PublishRecordEntity,
    account: PlatformAccountEntity,
  ): Promise<CollectedDataItem> {
    // 视频号无公开数据 API，仅企业微信渠道可回收部分数据
    return {
      contentId: record.contentId,
      platform: 'wechat_channel',
      platformContentId: record.platformPostId,
      views: 0, likes: 0, comments: 0, shares: 0, saves: 0,
      engagementRate: 0,
      collectedAt: new Date(),
    };
  }

  // ==================== 分析与诊断 ====================

  /** 异常检测 */
  private detectAnomalies(
    record: PublishRecordEntity,
    data: CollectedDataItem,
  ): FeedbackReport['anomalies'][0] | null {
    // 发布24小时零播放 → 可能限流
    const hoursSincePublish = record.publishedAt
      ? (Date.now() - record.publishedAt.getTime()) / 3600000
      : 0;
    if (hoursSincePublish > 24 && data.views === 0) {
      return { contentId: record.contentId, issue: '发布超过24小时零播放，可能被限流', severity: 'high' };
    }
    // 互动率异常低
    if (data.views > 1000 && data.engagementRate < 0.01) {
      return { contentId: record.contentId, issue: `高播放但低互动(${(data.engagementRate * 100).toFixed(2)}%)，内容吸引力不足`, severity: 'medium' };
    }
    // 完播率低
    if (data.completionRate !== undefined && data.completionRate < 0.2) {
      return { contentId: record.contentId, issue: `完播率过低(${(data.completionRate * 100).toFixed(0)}%)，开头吸引力不足`, severity: 'medium' };
    }
    return null;
  }

  /** AI 生成优化建议 */
  private async generateRecommendations(
    items: CollectedDataItem[],
    anomalies: FeedbackReport['anomalies'],
  ): Promise<string[]> {
    if (items.length === 0) return ['暂无足够数据生成建议，请先发布一些内容'];

    const topAvg = items
      .sort((a, b) => b.engagementRate - a.engagementRate)
      .slice(0, 3);
    const bottomAvg = items
      .sort((a, b) => a.engagementRate - b.engagementRate)
      .slice(0, 3);

    const prompt = `基于以下内容数据，给出3-5条可操作的内容优化建议：

高表现内容（平均互动率: ${(topAvg.reduce((s, i) => s + i.engagementRate, 0) / topAvg.length * 100).toFixed(2)}%）
低表现内容（平均互动率: ${(bottomAvg.reduce((s, i) => s + i.engagementRate, 0) / bottomAvg.length * 100).toFixed(2)}%）
异常数: ${anomalies.length}

请给出简洁的中文建议列表（每条不超过30字）。`;

    try {
      const result = await this.llmRouter.chat(prompt, { tier: 'flash', maxTokens: 500 });
      return result.content.split('\n').filter((l: string) => l.trim()).slice(0, 5);
    } catch {
      return [
        '建议优化视频开头3秒的吸引力',
        '尝试在发布后1小时内积极回复评论',
        '对比高表现内容，调整话题标签策略',
      ];
    }
  }

  /** AI 生成日报洞察 */
  private async generateAiInsights(report: FeedbackReport): Promise<string> {
    const prompt = `分析以下内容数据并生成洞察：
总内容: ${report.totalItems}条，总播放: ${report.totalViews}，平均互动率: ${(report.avgEngagementRate * 100).toFixed(2)}%，异常数: ${report.anomalies.length}

请用2-3句话总结关键发现。`;

    try {
      const result = await this.llmRouter.chat(prompt, { tier: 'flash', maxTokens: 300 });
      return result.content;
    } catch {
      return `共回收${report.totalItems}条内容数据，总播放${report.totalViews}次。`;
    }
  }

  // ==================== 工具方法 ====================

  private calcEngagement(data: Record<string, unknown> & { statistics?: Record<string, unknown> }): number {
    const stats = data.statistics;
    const likes = (data.digg_count || stats?.digg_count || data.likes || 0) as number;
    const comments = (data.comment_count || stats?.comment_count || data.comments || 0) as number;
    const shares = (data.share_count || stats?.share_count || data.shares || 0) as number;
    const saves = (data.collect_count || data.saves || 0) as number;
    const views = (data.play_count || stats?.play_count || data.views || 1) as number;
    return (likes + comments * 2 + shares * 3 + saves * 2) / Math.max(views, 1);
  }

  // ==================== Task 4.1 主闭环：反馈汇聚 → 选题回哺 ====================

  /**
   * 汇聚回收数据回写选题（主闭环最后一跳：feedback → topic）
   *
   * 设计意图：
   *   - 选题 → 创作（contents.topic_id 显式血缘）→ 发布 → 数据回收（content_stats）后，
   *     按选题聚合其全部内容表现，回写 topics.hot_score / feedback_meta / last_feedback_at；
   *     存在已发布且已回收数据的内容时，选题状态推进为 completed（完成闭环语义）。
   *   - 纯数据库聚合，不依赖外部平台 API（区别于 collectAllPlatforms 的平台拉取链路），
   *     闭环测试与定时任务均可直接驱动。
   *   - 热度口径：总互动量对数压缩 + 平均互动率，避免单条爆款淹没整体质量信号。
   *   - owner 口径：userId 可选（Task 1.3），传入时仅回写该用户名下选题，防越权写。
   */
  async syncFeedbackToTopics(userId?: string): Promise<Array<{ topicId: string; hotScore: number; contentCount: number }>> {
    const contents = await this.contentRepo.find();
    const byTopic = new Map<string, { views: number; likes: number; comments: number; shares: number; saves: number; engagementSum: number; contentCount: number; hasPublishedAndCollected: boolean }>();
    for (const content of contents) {
      if (!content.topicId) continue;
      const stat = await this.statRepo.findOne({ where: { contentId: content.id } });
      if (!stat) continue;
      const agg = byTopic.get(content.topicId) ?? { views: 0, likes: 0, comments: 0, shares: 0, saves: 0, engagementSum: 0, contentCount: 0, hasPublishedAndCollected: false };
      agg.views += stat.views || 0;
      agg.likes += stat.likes || 0;
      agg.comments += stat.comments || 0;
      agg.shares += stat.shares || 0;
      agg.saves += stat.saves || 0;
      agg.engagementSum += stat.engagementRate || 0;
      agg.contentCount += 1;
      if (content.status === 'published' && stat.lastCollectedAt) {
        agg.hasPublishedAndCollected = true;
      }
      byTopic.set(content.topicId, agg);
    }

    const now = new Date();
    const results: Array<{ topicId: string; hotScore: number; contentCount: number }> = [];
    for (const [topicId, agg] of byTopic) {
      const interactions = agg.likes + agg.comments + agg.shares + agg.saves;
      const avgEngagementRate = agg.contentCount > 0 ? agg.engagementSum / agg.contentCount : 0;
      const hotScore = Math.log10(1 + interactions) * (1 + avgEngagementRate);
      const updateWhere: Record<string, unknown> = userId ? { id: topicId, userId } : { id: topicId };
      await this.topicRepo.update(updateWhere, {
        hotScore,
        feedbackMeta: {
          contentCount: agg.contentCount,
          views: agg.views,
          likes: agg.likes,
          comments: agg.comments,
          shares: agg.shares,
          avgEngagementRate,
          syncedAt: now.toISOString(),
        },
        lastFeedbackAt: now,
        ...(agg.hasPublishedAndCollected ? { status: 'completed' as const } : {}),
      });
      results.push({ topicId, hotScore, contentCount: agg.contentCount });
      this.logger.log(
        '反馈回哺选题: topicId=' + topicId + ', hotScore=' + hotScore.toFixed(4) + ', contents=' + agg.contentCount,
      );
    }
    return results;
  }
}
