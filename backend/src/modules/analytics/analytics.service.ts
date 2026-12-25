import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThanOrEqual } from 'typeorm';
import { ContentEntity } from '../content/entities/content.entity';
import { ContentStatEntity } from '../content/entities/content-stat.entity';
import { PublishRecordEntity } from '../publish/entities/publish-record.entity';
import { PlatformAccountEntity } from '../matrix/entities/platform-account.entity';
import { DataTrackingRecordEntity } from './data-tracking-record.entity';

/**
 * 数据追踪记录创建入参
 * 字段对齐 Task 7.1 规格中的 DataTrackingRecord 接口
 */
export interface CreateTrackingRecordInput {
  publishRecordId: string;
  contentId: string;
  contentTitle?: string;
  platform: string;
  accountId?: string;
  accountName?: string;
  platformPostId?: string;
  publishedAt: Date;
}

/**
 * 数据追踪记录列表查询入参
 */
export interface ListTrackingRecordsOptions {
  platform?: string;
  contentId?: string;
  startDate?: string;
  endDate?: string;
  page?: number;
  pageSize?: number;
}

/**
 * 统一分析结果类型（P0-09: 禁止 mock 数据）
 *
 * 设计意图：
 *   - 平台 API 失败或数据不可用时，data 为 null，error 说明原因，partial=true
 *   - 聚合时部分维度不可用时，data 可能仍有值，但 partial=true 且列出受影响维度
 *   - 前端依据 partial 与 affectedDimensions 展示"部分数据不可用"横幅
 */
export interface AnalyticsResult<T> {
  data: T | null;
  error?: string;
  partial: boolean;
  /** 受影响的维度/平台列表（partial=true 时有值） */
  affectedDimensions?: string[];
}

/**
 * 数据追踪汇总结果（P0-09: 含 partial 标记）
 */
export interface TrackingOverviewData {
  totalPlays: number;
  totalLikes: number;
  totalComments: number;
  totalShares: number;
  totalSaves: number;
  totalFollowers: number;
  totalRecords: number;
  byPlatform: Array<{ platform: string; plays: number; engagement: number; records: number }>;
}

/**
 * 数据概览结果（P0-09: 含 partial 标记）
 */
export interface OverviewData {
  totalContents: number;
  publishedContents: number;
  draftContents: number;
  totalAccounts: number;
  activeAccounts: number;
  totalPublishRecords: number;
  publishedRecords: number;
  failedRecords: number;
  avgEngagementRate: number;
}

@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger(AnalyticsService.name);

  constructor(
    @InjectRepository(ContentEntity)
    private readonly contentRepo: Repository<ContentEntity>,
    @InjectRepository(ContentStatEntity)
    private readonly statRepo: Repository<ContentStatEntity>,
    @InjectRepository(PublishRecordEntity)
    private readonly recordRepo: Repository<PublishRecordEntity>,
    @InjectRepository(PlatformAccountEntity)
    private readonly accountRepo: Repository<PlatformAccountEntity>,
    @InjectRepository(DataTrackingRecordEntity)
    private readonly trackingRepo: Repository<DataTrackingRecordEntity>,
  ) { }

  async getOverview(): Promise<AnalyticsResult<OverviewData>> {
    const affectedDimensions: string[] = [];

    try {
      // 合并为条件聚合查询，减少数据库往返
      // P0-09: 每个子查询独立 try-catch，失败时标注 partial 而非整体抛错
      let contentStats: Record<string, unknown> | null = null;
      try {
        contentStats = (await this.contentRepo
          .createQueryBuilder('c')
          .select('COUNT(c.id)', 'total')
          .addSelect("SUM(CASE WHEN c.status = 'published' THEN 1 ELSE 0 END)", 'published')
          .addSelect("SUM(CASE WHEN c.status = 'draft' THEN 1 ELSE 0 END)", 'draft')
          .getRawOne()) ?? null;
      } catch (err) {
        affectedDimensions.push('content');
        this.logger.warn(`概览-内容统计失败: ${(err as Error).message}`);
      }

      let accountStats: Record<string, unknown> | null = null;
      try {
        accountStats = (await this.accountRepo
          .createQueryBuilder('a')
          .select('COUNT(a.id)', 'total')
          .addSelect("SUM(CASE WHEN a.accountStatus = 'active' THEN 1 ELSE 0 END)", 'active')
          .getRawOne()) ?? null;
      } catch (err) {
        affectedDimensions.push('account');
        this.logger.warn(`概览-账号统计失败: ${(err as Error).message}`);
      }

      let publishStats: Record<string, unknown> | null = null;
      try {
        publishStats = (await this.recordRepo
          .createQueryBuilder('p')
          .select('COUNT(p.id)', 'total')
          .addSelect("SUM(CASE WHEN p.status = 'published' THEN 1 ELSE 0 END)", 'published')
          .addSelect("SUM(CASE WHEN p.status = 'failed' THEN 1 ELSE 0 END)", 'failed')
          .getRawOne()) ?? null;
      } catch (err) {
        affectedDimensions.push('publish');
        this.logger.warn(`概览-发布统计失败: ${(err as Error).message}`);
      }

      let engagementAgg: Record<string, unknown> | null = null;
      try {
        engagementAgg = (await this.statRepo
          .createQueryBuilder('s')
          .select('AVG(s.engagementRate)', 'avgEngagementRate')
          .getRawOne()) ?? null;
      } catch (err) {
        affectedDimensions.push('engagement');
        this.logger.warn(`概览-互动率统计失败: ${(err as Error).message}`);
      }

      // 全部子查询失败时返回 null
      if (contentStats === null && accountStats === null && publishStats === null && engagementAgg === null) {
        return {
          data: null,
          error: '所有概览维度均不可用',
          partial: true,
          affectedDimensions,
        };
      }

      return {
        data: {
          totalContents: Number(contentStats?.total) || 0,
          publishedContents: Number(contentStats?.published) || 0,
          draftContents: Number(contentStats?.draft) || 0,
          totalAccounts: Number(accountStats?.total) || 0,
          activeAccounts: Number(accountStats?.active) || 0,
          totalPublishRecords: Number(publishStats?.total) || 0,
          publishedRecords: Number(publishStats?.published) || 0,
          failedRecords: Number(publishStats?.failed) || 0,
          avgEngagementRate: Number(engagementAgg?.avgEngagementRate) || 0,
        },
        partial: affectedDimensions.length > 0,
        affectedDimensions: affectedDimensions.length > 0 ? affectedDimensions : undefined,
      };
    } catch (error) {
      this.logger.error(`获取概览数据失败: ${(error as Error).message}`, (error as Error).stack);
      return {
        data: null,
        error: (error as Error).message,
        partial: true,
      };
    }
  }

  async getTrends(
    days = 7,
  ): Promise<{ dates: string[]; publishCounts: number[]; engagementRates: number[] }> {
    try {
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);
      startDate.setHours(0, 0, 0, 0);

      const raw = await this.recordRepo
        .createQueryBuilder('p')
        .select("DATE(p.createdAt)", 'date')
        .addSelect("COUNT(p.id)", 'count')
        .addSelect("AVG(s.engagementRate)", 'avgRate')
        // 2026-08-22：原生 join 条件使用物理列名（snake_case），
        // 避免 camelCase 依赖隐式解析；content_id 类型已由迁移统一为 varchar
        .leftJoin('content_stats', 's', 's.content_id = p.content_id')
        .where('p.createdAt >= :startDate', { startDate })
        .groupBy("DATE(p.createdAt)")
        .orderBy("DATE(p.createdAt)", 'ASC')
        .getRawMany();

      // 构建完整日期序列，缺失日期补 0
      const dateMap = new Map<string, { count: number; avgRate: number }>();
      for (const r of raw) {
        dateMap.set(r.date, {
          count: Number(r.count) || 0,
          avgRate: Number(r.avgRate) || 0,
        });
      }

      const dates: string[] = [];
      const publishCounts: number[] = [];
      const engagementRates: number[] = [];

      for (let i = 0; i < days; i++) {
        const d = new Date(startDate);
        d.setDate(d.getDate() + i);
        const dateStr = d.toISOString().split('T')[0];
        const item = dateMap.get(dateStr);
        dates.push(dateStr);
        publishCounts.push(item?.count ?? 0);
        engagementRates.push(item?.avgRate ?? 0);
      }

      return { dates, publishCounts, engagementRates };
    } catch (error) {
      this.logger.error(`获取趋势数据失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async getRanking(
    type = 'content',
    limit = 10,
    platform?: string,
  ): Promise<Record<string, unknown>[]> {
    try {
      if (type === 'account') {
        const qb = this.accountRepo
          .createQueryBuilder('a')
          .select(['a.id', 'a.platform', 'a.platformUsername', 'a.displayName', 'a.followerCount', 'a.healthScore'])
          .orderBy('a.followerCount', 'DESC')
          .take(limit);
        if (platform) {
          qb.andWhere('a.platform = :platform', { platform });
        }
        const accounts = await qb.getMany();
        return accounts.map((account, index) => ({
          rank: index + 1,
          accountId: account.id,
          accountName: account.displayName ?? account.platformUsername ?? '',
          platform: account.platform,
          followerCount: account.followerCount ?? 0,
          healthScore: account.healthScore ?? 0,
        }));
      }

      // 性能优化（2026-07-20）：
      //   - 使用 leftJoin + addSelect 明确指定 content 表所需字段，
      //     避免 leftJoinAndSelect 加载整个 content 对象（包含 body 全文等大字段）
      //   - 仅查询排行榜展示需要的字段：id/title/platform/contentType/publishedAt
      // 2026-08-22：改用显式物理列 join + ::text 类型对齐。
      // 此前依赖关系 join 走 synchronize 残留的 uuid 驼峰列，与全库 varchar
      // 口径分裂导致 uuid = character varying 500；现统一以 s.content_id(varchar)
      // 为准，contents.id 侧做无损 ::text 投影。
      const rows = await this.statRepo
        .createQueryBuilder('s')
        .leftJoin('contents', 'c', 'c."id"::text = s.content_id')
        .select('s.content_id', 'content_id')
        .addSelect('s.views', 'views')
        .addSelect('s.likes', 'likes')
        .addSelect('s.comments', 'comments')
        .addSelect('s.shares', 'shares')
        .addSelect('s.engagement_rate', 'engagement_rate')
        .addSelect('c.title', 'title')
        .addSelect('c.platform', 'platform')
        .addSelect('c.content_type', 'content_type')
        .addSelect('c.published_at', 'published_at')
        .orderBy('s.views', 'DESC')
        .take(limit);

      if (platform) {
        rows.andWhere('c.platform = :platform', { platform });
      }

      const rawStats = await rows.getRawMany();

      return rawStats.map((row, index) => ({
        rank: index + 1,
        contentId: row.content_id,
        title: row.title ?? '',
        platform: row.platform ?? '',
        contentType: row.content_type ?? '',
        views: Number(row.views) || 0,
        likes: Number(row.likes) || 0,
        comments: Number(row.comments) || 0,
        shares: Number(row.shares) || 0,
        engagementRate: Number(row.engagement_rate) || 0,
        publishedAt: row.published_at ?? null,
      }));
    } catch (error) {
      this.logger.error(`获取排行榜数据失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async getAnomalies(
    days = 7,
    threshold = 2,
  ): Promise<Record<string, unknown>[]> {
    try {
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const rows = await this.statRepo
        .createQueryBuilder('s')
        .select('s.engagement_rate', 'rate')
        .where('s.updated_at >= :start', { start: startDate })
        .getRawMany();

      const rates = rows.map((r) => parseFloat(r.rate || '0')).filter((r) => !isNaN(r));

      const count = rates.length;
      if (count === 0) return [];

      const mean = rates.reduce((sum, r) => sum + r, 0) / count;
      const variance = rates.reduce((sum, r) => sum + Math.pow(r - mean, 2), 0) / count;
      const stdDev = Math.sqrt(variance);

      const upperBound = mean + threshold * stdDev;
      const lowerBound = mean - threshold * stdDev;

      return this.statRepo
        .createQueryBuilder('s')
        // 2026-08-22：显式物理列 join + ::text 对齐（同 getRanking 修复说明）
        .leftJoin('contents', 'c', 'c."id"::text = s.content_id')
        .select('c.id', 'c_id')
        .addSelect('c.title', 'c_title')
        .addSelect('s.engagement_rate', 's_engagement_rate')
        .addSelect('s.updated_at', 's_updated_at')
        .where('s.updated_at >= :start', { start: startDate })
        .andWhere('(s.engagement_rate > :upper OR s.engagement_rate < :lower)', {
          upper: upperBound,
          lower: lowerBound,
        })
        .orderBy('s.engagementRate', 'DESC')
        .getRawMany();
    } catch (error) {
      this.logger.error(`获取异常数据失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async getPlatformDistribution(): Promise<Record<string, unknown>[]> {
    try {
      return this.accountRepo
        .createQueryBuilder('a')
        .select('a.platform', 'platform')
        .addSelect('COUNT(*)', 'count')
        .groupBy('a.platform')
        .getRawMany();
    } catch (error) {
      this.logger.error(`获取平台分布数据失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async getAccountHealth(): Promise<Record<string, unknown>> {
    try {
      const stats = await this.accountRepo
        .createQueryBuilder('a')
        .select('COUNT(a.id)', 'total')
        .addSelect("SUM(CASE WHEN a.accountStatus = 'active' THEN 1 ELSE 0 END)", 'active')
        .addSelect("SUM(CASE WHEN a.accountStatus = 'expired' THEN 1 ELSE 0 END)", 'expired')
        .addSelect("SUM(CASE WHEN a.accountStatus = 'disabled' THEN 1 ELSE 0 END)", 'disabled')
        .addSelect("SUM(CASE WHEN a.accountStatus = 'banned' THEN 1 ELSE 0 END)", 'banned')
        .addSelect('AVG(a.healthScore)', 'avgHealthScore')
        .getRawOne();

      return {
        total: Number(stats?.total) || 0,
        active: Number(stats?.active) || 0,
        expired: Number(stats?.expired) || 0,
        disabled: Number(stats?.disabled) || 0,
        banned: Number(stats?.banned) || 0,
        avgHealthScore: Math.round(Number(stats?.avgHealthScore) || 0),
      };
    } catch (error) {
      this.logger.error(`获取账号健康度统计失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  // ============ Task 7.1: 数据追踪记录管理 ============

  /**
   * 发布完成后创建数据追踪记录
   *
   * 设计意图：
   *   - 每次发布成功后立即创建一条初始化的追踪记录（指标全 0）
   *   - 后续由定时任务（Task 7.2）从平台拉取真实数据并更新
   *   - 通过 publishRecordId 唯一约束避免重复创建
   *
   * 幂等性：若同 publishRecordId 的追踪记录已存在，直接返回已有记录
   */
  async createTrackingRecord(
    input: CreateTrackingRecordInput,
  ): Promise<DataTrackingRecordEntity> {
    try {
      const existing = await this.trackingRepo.findOne({
        where: { publishRecordId: input.publishRecordId },
      });
      if (existing) {
        this.logger.log(`追踪记录已存在: publishRecordId=${input.publishRecordId}`);
        return existing;
      }

      const now = new Date();
      const record = this.trackingRepo.create({
        publishRecordId: input.publishRecordId,
        contentId: input.contentId,
        contentTitle: input.contentTitle ?? null,
        platform: input.platform,
        accountId: input.accountId ?? null,
        accountName: input.accountName ?? null,
        platformPostId: input.platformPostId ?? null,
        publishedAt: input.publishedAt,
        metrics: {
          plays: 0,
          likes: 0,
          comments: 0,
          shares: 0,
          saves: 0,
          followers: 0,
        },
        // P0-09: 初始记录用 manual 而非 mock，表示系统初始化的零值（非伪造）
        source: 'manual',
        lastUpdated: now,
      });
      const saved = await this.trackingRepo.save(record);
      this.logger.log(
        `追踪记录已创建: publishRecordId=${input.publishRecordId}, platform=${input.platform}`,
      );
      return saved;
    } catch (error) {
      this.logger.error(
        `创建追踪记录失败: ${(error as Error).message}`,
        (error as Error).stack,
      );
      throw error;
    }
  }

  /**
   * 查询数据追踪记录列表（分页）
   * 支持按平台、内容、时间范围筛选
   */
  async listTrackingRecords(
    options: ListTrackingRecordsOptions = {},
  ): Promise<{ items: DataTrackingRecordEntity[]; total: number }> {
    try {
      const page = Math.max(options.page ?? 1, 1);
      const pageSize = Math.min(options.pageSize ?? 20, 100);

      const qb = this.trackingRepo.createQueryBuilder('t');
      if (options.platform) {
        qb.andWhere('t.platform = :platform', { platform: options.platform });
      }
      if (options.contentId) {
        qb.andWhere('t.contentId = :contentId', { contentId: options.contentId });
      }
      if (options.startDate) {
        qb.andWhere('t.publishedAt >= :startDate', {
          startDate: new Date(options.startDate),
        });
      }
      if (options.endDate) {
        qb.andWhere('t.publishedAt <= :endDate', {
          endDate: new Date(options.endDate),
        });
      }
      qb.orderBy('t.publishedAt', 'DESC')
        .skip((page - 1) * pageSize)
        .take(pageSize);
      const [items, total] = await qb.getManyAndCount();
      return { items, total };
    } catch (error) {
      this.logger.error(
        `查询追踪记录列表失败: ${(error as Error).message}`,
        (error as Error).stack,
      );
      throw error;
    }
  }

  /**
   * 获取数据追踪汇总指标（用于数据中心首屏卡片）
   *
   * 聚合所有追踪记录的总播放量、总互动量、总粉丝增长，
   * 并按平台分组返回，支撑数据中心可视化图表。
   *
   * P0-09: 显式过滤 source='mock' 的记录（历史伪造数据），
   * 若有过滤则在 partial 中标注受影响平台。
   *
   * 2026-08-23 P2 性能修复：全表 find() + 内存累加改为 SQL 聚合
   * （SUM/COUNT GROUP BY platform），metrics 为 JSON 文本列，用
   * (NULLIF(metrics,'')::jsonb ->> key)::numeric 提取；返回结构保持兼容。
   */
  async getTrackingOverview(): Promise<AnalyticsResult<TrackingOverviewData>> {
    try {
      const rows = await this.trackingRepo
        .createQueryBuilder('t')
        .select('t.platform', 'platform')
        .addSelect('COUNT(*)', 'records')
        .addSelect("COALESCE(SUM((NULLIF(t.metrics, '')::jsonb ->> 'plays')::numeric), 0)", 'plays')
        .addSelect("COALESCE(SUM((NULLIF(t.metrics, '')::jsonb ->> 'likes')::numeric), 0)", 'likes')
        .addSelect("COALESCE(SUM((NULLIF(t.metrics, '')::jsonb ->> 'comments')::numeric), 0)", 'comments')
        .addSelect("COALESCE(SUM((NULLIF(t.metrics, '')::jsonb ->> 'shares')::numeric), 0)", 'shares')
        .addSelect("COALESCE(SUM((NULLIF(t.metrics, '')::jsonb ->> 'saves')::numeric), 0)", 'saves')
        .addSelect("COALESCE(SUM((NULLIF(t.metrics, '')::jsonb ->> 'followers')::numeric), 0)", 'followers')
        .where("t.source <> :mockSource", { mockSource: 'mock' })
        .groupBy('t.platform')
        .getRawMany<{
          platform: string;
          records: string;
          plays: string;
          likes: string;
          comments: string;
          shares: string;
          saves: string;
          followers: string;
        }>();

      // P0-09 兼容：mock 平台仍需在 partial/affectedDimensions 中标注（独立轻量查询）
      const mockPlatformRows = await this.trackingRepo
        .createQueryBuilder('m')
        .select('m.platform', 'platform')
        .where('m.source = :mockSource', { mockSource: 'mock' })
        .groupBy('m.platform')
        .getRawMany<{ platform: string }>();
      const affectedDimensions = mockPlatformRows.map((r) => r.platform);

      const totals = {
        totalPlays: 0,
        totalLikes: 0,
        totalComments: 0,
        totalShares: 0,
        totalSaves: 0,
        totalFollowers: 0,
        totalRecords: 0,
      };
      const byPlatform = rows.map((row) => {
        const plays = Number(row.plays) || 0;
        const likes = Number(row.likes) || 0;
        const comments = Number(row.comments) || 0;
        const shares = Number(row.shares) || 0;
        const saves = Number(row.saves) || 0;
        const followers = Number(row.followers) || 0;
        const records = Number(row.records) || 0;

        totals.totalPlays += plays;
        totals.totalLikes += likes;
        totals.totalComments += comments;
        totals.totalShares += shares;
        totals.totalSaves += saves;
        totals.totalFollowers += followers;
        totals.totalRecords += records;

        return {
          platform: row.platform,
          plays,
          engagement: likes + comments + shares + saves,
          records,
        };
      });

      return {
        data: { ...totals, byPlatform },
        partial: affectedDimensions.length > 0,
        affectedDimensions: affectedDimensions.length > 0 ? affectedDimensions : undefined,
      };
    } catch (error) {
      this.logger.error(
        `获取追踪汇总失败: ${(error as Error).message}`,
        (error as Error).stack,
      );
      return {
        data: null,
        error: (error as Error).message,
        partial: true,
      };
    }
  }

  /**
   * 查询需要更新数据的已发布记录
   * 供 Task 7.2 定时拉取任务调用
   *
   * 策略：返回状态为 published 且 publishedAt 在 cutoff 之前的记录
   */
  async findPublishedRecordsForSync(
    cutoffMinutes = 30,
  ): Promise<PublishRecordEntity[]> {
    const cutoff = new Date(Date.now() - cutoffMinutes * 60 * 1000);
    return this.recordRepo.find({
      where: {
        status: 'published' as PublishRecordEntity['status'],
        publishedAt: LessThanOrEqual(cutoff),
      },
      take: 100,
    });
  }

  /**
   * 更新追踪记录的指标数据（供定时拉取任务调用）
   */
  async updateTrackingMetrics(
    publishRecordId: string,
    metrics: Partial<DataTrackingRecordEntity['metrics']>,
    source: 'platform' | 'manual' = 'platform',
  ): Promise<void> {
    const record = await this.trackingRepo.findOne({
      where: { publishRecordId },
    });
    if (!record) {
      this.logger.warn(`更新追踪指标失败：记录不存在 publishRecordId=${publishRecordId}`);
      return;
    }
    record.metrics = {
      plays: metrics.plays ?? record.metrics.plays,
      likes: metrics.likes ?? record.metrics.likes,
      comments: metrics.comments ?? record.metrics.comments,
      shares: metrics.shares ?? record.metrics.shares,
      saves: metrics.saves ?? record.metrics.saves,
      followers: metrics.followers ?? record.metrics.followers,
    };
    record.source = source;
    record.lastUpdated = new Date();
    await this.trackingRepo.save(record);

    // Task 4.1 主闭环：数据回收跳 → 按内容聚合回写 content_stats（反馈学习的数据基础）
    await this.syncContentStatsFromTracking(record.contentId);
  }

  /**
   * Task 4.1 主闭环：按 contentId 聚合 data_tracking_records → 回写 content_stats
   *
   * 设计意图：content_stats 是内容级聚合视图，矩阵发布（一稿多投）总量 =
   * 各平台追踪记录之和；每次指标回收后同步刷新，供反馈学习
   * （feedback-loop.syncFeedbackToTopics → 选题回哺）消费。聚合失败仅告警，
   * 不影响追踪记录本身的写入。
   */
  private async syncContentStatsFromTracking(contentId: string): Promise<void> {
    try {
      const records = await this.trackingRepo.find({ where: { contentId } });
      if (records.length === 0) return;
      const views = records.reduce((sum, r) => sum + (r.metrics?.plays || 0), 0);
      const likes = records.reduce((sum, r) => sum + (r.metrics?.likes || 0), 0);
      const comments = records.reduce((sum, r) => sum + (r.metrics?.comments || 0), 0);
      const shares = records.reduce((sum, r) => sum + (r.metrics?.shares || 0), 0);
      const saves = records.reduce((sum, r) => sum + (r.metrics?.saves || 0), 0);
      const engagementRate = views > 0 ? (likes + comments + shares + saves) / views : 0;
      const existing = await this.statRepo.findOne({ where: { contentId } });
      const payload = { views, likes, comments, shares, saves, engagementRate, lastCollectedAt: new Date() };
      if (existing) {
        await this.statRepo.update({ contentId }, payload);
      } else {
        await this.statRepo.save({ contentId, ...payload });
      }
    } catch (err) {
      this.logger.warn('聚合回写 content_stats 失败: contentId=' + contentId + ' err=' + (err instanceof Error ? err.message : String(err)));
    }
  }
}
