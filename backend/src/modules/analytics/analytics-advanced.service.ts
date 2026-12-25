import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DataTrackingRecordEntity } from './data-tracking-record.entity';
import { PlatformAccountEntity } from '../matrix/entities/platform-account.entity';

/**
 * 高级数据分析服务（Task 17.1: 多维度数据展示）
 *
 * 设计意图：
 *   - 与 AnalyticsService 分离，避免主 service 文件超过 300 行规范上限
 *   - 提供 Task 17 要求的 5 个新维度：转化/ROI/竞品/趋势预测/归因汇总
 *   - 所有方法支持时间/平台/账号/内容维度筛选（Task 17.2）
 *
 * 注：归因模块（attribution）已下线，原依赖 AttributionService 的 ROI 真实成本数据
 *   和归因汇总逻辑已降级为：ROI 一律走估算模型，归因汇总返回空结果。
 */
@Injectable()
export class AnalyticsAdvancedService {
  private readonly logger = new Logger(AnalyticsAdvancedService.name);

  constructor(
    @InjectRepository(DataTrackingRecordEntity)
    private readonly trackingRepo: Repository<DataTrackingRecordEntity>,
    @InjectRepository(PlatformAccountEntity)
    private readonly accountRepo: Repository<PlatformAccountEntity>,
  ) { }

  /**
   * Task 17.1: 转化率分析
   *
   * 指标定义：
   *   - 播放→互动转化率 = (likes+comments+shares+saves) / plays
   *   - 互动→粉丝转化率 = followers / (likes+comments+shares+saves)
   *   - 播放→粉丝转化率 = followers / plays
   */
  async getConversion(filters: AnalyticsFilter): Promise<{
    overall: {
      playToEngagementRate: number;
      engagementToFollowerRate: number;
      playToFollowerRate: number;
      totalPlays: number;
      totalEngagement: number;
      totalFollowers: number;
    };
    byPlatform: Array<{
      platform: string;
      plays: number;
      engagement: number;
      followers: number;
      playToEngagementRate: number;
      engagementToFollowerRate: number;
    }>;
  }> {
    try {
      const qb = this.buildFilteredQuery(filters);
      const records = await qb.getMany();

      const totals = { plays: 0, engagement: 0, followers: 0 };
      const platformMap = new Map<string, { plays: number; engagement: number; followers: number }>();

      for (const r of records) {
        const eng = (r.metrics.likes ?? 0) + (r.metrics.comments ?? 0)
          + (r.metrics.shares ?? 0) + (r.metrics.saves ?? 0);
        totals.plays += r.metrics.plays ?? 0;
        totals.engagement += eng;
        totals.followers += r.metrics.followers ?? 0;

        const entry = platformMap.get(r.platform) ?? { plays: 0, engagement: 0, followers: 0 };
        entry.plays += r.metrics.plays ?? 0;
        entry.engagement += eng;
        entry.followers += r.metrics.followers ?? 0;
        platformMap.set(r.platform, entry);
      }

      const safeRate = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 10000) / 100 : 0);

      const byPlatform = Array.from(platformMap.entries()).map(([platform, v]) => ({
        platform,
        plays: v.plays,
        engagement: v.engagement,
        followers: v.followers,
        playToEngagementRate: safeRate(v.engagement, v.plays),
        engagementToFollowerRate: safeRate(v.followers, v.engagement),
      }));

      return {
        overall: {
          playToEngagementRate: safeRate(totals.engagement, totals.plays),
          engagementToFollowerRate: safeRate(totals.followers, totals.engagement),
          playToFollowerRate: safeRate(totals.followers, totals.plays),
          totalPlays: totals.plays,
          totalEngagement: totals.engagement,
          totalFollowers: totals.followers,
        },
        byPlatform,
      };
    } catch (error) {
      this.logger.error(`转化率分析失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * Task 17.1: ROI 分析
   *
   * 简化模型（无真实成本数据时）：
   *   - 投入成本 = 内容数 × 单条内容平均成本（默认 50 元）
   *   - 产出价值 = 互动量 × 0.5 元 + 粉丝增长 × 5 元 + 播放量 × 0.05 元
   *   - ROI = (产出 - 投入) / 投入 × 100%
   *
   * 注：归因模块已下线，原优先使用真实成本数据的逻辑已移除，统一走估算模型。
   */
  async getRoi(filters: AnalyticsFilter): Promise<{
    totalCost: number;
    totalRevenue: number;
    roi: number;
    byPlatform: Array<{
      platform: string;
      cost: number;
      revenue: number;
      roi: number;
      contentCount: number;
    }>;
    costSource: 'attribution' | 'estimated';
  }> {
    try {
      const qb = this.buildFilteredQuery(filters);
      const records = await qb.getMany();

      const AVG_COST_PER_CONTENT = 50;
      const VALUE_PER_ENGAGEMENT = 0.5;
      const VALUE_PER_FOLLOWER = 5;
      const VALUE_PER_PLAY = 0.05;

      const platformMap = new Map<string, {
        cost: number; revenue: number; contentCount: number;
        plays: number; engagement: number; followers: number;
      }>();

      const contentIdSet = new Set<string>();
      let totalPlays = 0, totalEngagement = 0, totalFollowers = 0;

      for (const r of records) {
        contentIdSet.add(r.contentId);
        const eng = (r.metrics.likes ?? 0) + (r.metrics.comments ?? 0)
          + (r.metrics.shares ?? 0) + (r.metrics.saves ?? 0);
        totalPlays += r.metrics.plays ?? 0;
        totalEngagement += eng;
        totalFollowers += r.metrics.followers ?? 0;

        const entry = platformMap.get(r.platform) ?? {
          cost: 0, revenue: 0, contentCount: 0,
          plays: 0, engagement: 0, followers: 0,
        };
        entry.plays += r.metrics.plays ?? 0;
        entry.engagement += eng;
        entry.followers += r.metrics.followers ?? 0;
        entry.contentCount += 1;
        platformMap.set(r.platform, entry);
      }

      const totalContentCount = contentIdSet.size;
      const totalCost = totalContentCount * AVG_COST_PER_CONTENT;
      const totalRevenue = totalEngagement * VALUE_PER_ENGAGEMENT
        + totalFollowers * VALUE_PER_FOLLOWER
        + totalPlays * VALUE_PER_PLAY;

      const safeRoi = (rev: number, cost: number) => (cost > 0 ? Math.round(((rev - cost) / cost) * 10000) / 100 : 0);

      const byPlatform = Array.from(platformMap.entries()).map(([platform, v]) => {
        const cost = v.contentCount * AVG_COST_PER_CONTENT;
        const revenue = v.engagement * VALUE_PER_ENGAGEMENT
          + v.followers * VALUE_PER_FOLLOWER
          + v.plays * VALUE_PER_PLAY;
        return {
          platform,
          cost: Math.round(cost * 100) / 100,
          revenue: Math.round(revenue * 100) / 100,
          roi: safeRoi(revenue, cost),
          contentCount: v.contentCount,
        };
      });

      return {
        totalCost: Math.round(totalCost * 100) / 100,
        totalRevenue: Math.round(totalRevenue * 100) / 100,
        roi: safeRoi(totalRevenue, totalCost),
        byPlatform,
        costSource: 'estimated',
      };
    } catch (error) {
      this.logger.error(`ROI 分析失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * Task 17.1: 竞品对比
   *
   * 同平台内不同账号的指标对比，返回 Top N 账号的关键指标
   */
  async getCompetitor(
    filters: AnalyticsFilter,
    topN = 10,
  ): Promise<{
    accounts: Array<{
      accountId: string;
      accountName: string;
      platform: string;
      plays: number;
      engagement: number;
      followers: number;
      contentCount: number;
      avgEngagementRate: number;
    }>;
  }> {
    try {
      const qb = this.buildFilteredQuery(filters);
      const records = await qb.getMany();

      const accountMap = new Map<string, {
        accountName: string; platform: string;
        plays: number; engagement: number; followers: number; contentCount: number;
      }>();

      for (const r of records) {
        const key = r.accountId || r.accountName || 'unknown';
        const entry = accountMap.get(key) ?? {
          accountName: r.accountName ?? '未知账号',
          platform: r.platform,
          plays: 0, engagement: 0, followers: 0, contentCount: 0,
        };
        const eng = (r.metrics.likes ?? 0) + (r.metrics.comments ?? 0)
          + (r.metrics.shares ?? 0) + (r.metrics.saves ?? 0);
        entry.plays += r.metrics.plays ?? 0;
        entry.engagement += eng;
        entry.followers += r.metrics.followers ?? 0;
        entry.contentCount += 1;
        accountMap.set(key, entry);
      }

      const accounts = Array.from(accountMap.entries())
        .map(([accountId, v]) => ({
          accountId,
          accountName: v.accountName,
          platform: v.platform,
          plays: v.plays,
          engagement: v.engagement,
          followers: v.followers,
          contentCount: v.contentCount,
          avgEngagementRate: v.plays > 0
            ? Math.round((v.engagement / v.plays) * 10000) / 100
            : 0,
        }))
        .sort((a, b) => b.engagement - a.engagement)
        .slice(0, topN);

      return { accounts };
    } catch (error) {
      this.logger.error(`竞品对比分析失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * Task 17.1: 趋势预测
   *
   * 基于历史 N 天数据，使用简单线性回归预测未来 7 天趋势
   * 预测指标：播放量、互动量
   */
  async getTrendPrediction(
    historicalDays = 30,
    predictDays = 7,
  ): Promise<{
    historical: Array<{ date: string; plays: number; engagement: number }>;
    predicted: Array<{ date: string; plays: number; engagement: number }>;
    metadata: {
      historicalDays: number;
      predictDays: number;
      playTrend: 'up' | 'down' | 'stable';
      engagementTrend: 'up' | 'down' | 'stable';
      confidence: number;
    };
  }> {
    try {
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - historicalDays);
      startDate.setHours(0, 0, 0, 0);

      const records = await this.trackingRepo
        .createQueryBuilder('t')
        .where('t.publishedAt >= :startDate', { startDate })
        .getMany();

      // 按日期聚合
      const dailyMap = new Map<string, { plays: number; engagement: number }>();
      for (const r of records) {
        const dateStr = new Date(r.publishedAt).toISOString().split('T')[0];
        const eng = (r.metrics.likes ?? 0) + (r.metrics.comments ?? 0)
          + (r.metrics.shares ?? 0) + (r.metrics.saves ?? 0);
        const entry = dailyMap.get(dateStr) ?? { plays: 0, engagement: 0 };
        entry.plays += r.metrics.plays ?? 0;
        entry.engagement += eng;
        dailyMap.set(dateStr, entry);
      }

      const historical: Array<{ date: string; plays: number; engagement: number }> = [];
      for (let i = 0; i < historicalDays; i++) {
        const d = new Date(startDate);
        d.setDate(d.getDate() + i);
        const dateStr = d.toISOString().split('T')[0];
        const item = dailyMap.get(dateStr);
        historical.push({
          date: dateStr,
          plays: item?.plays ?? 0,
          engagement: item?.engagement ?? 0,
        });
      }

      // 简单线性回归：y = a + b*x
      const linearRegression = (values: number[]) => {
        const n = values.length;
        if (n < 2) return { a: 0, b: 0 };
        const sumX = (n * (n - 1)) / 2;
        const sumY = values.reduce((s, v) => s + v, 0);
        const sumXY = values.reduce((s, v, i) => s + i * v, 0);
        const sumX2 = (n * (n - 1) * (2 * n - 1)) / 6;
        const denom = n * sumX2 - sumX * sumX;
        if (denom === 0) return { a: sumY / n, b: 0 };
        const b = (n * sumXY - sumX * sumY) / denom;
        const a = (sumY - b * sumX) / n;
        return { a, b };
      };

      const playValues = historical.map((h) => h.plays);
      const engValues = historical.map((h) => h.engagement);
      const playReg = linearRegression(playValues);
      const engReg = linearRegression(engValues);

      const predicted: Array<{ date: string; plays: number; engagement: number }> = [];
      const lastDate = new Date(startDate);
      lastDate.setDate(lastDate.getDate() + historicalDays - 1);
      for (let i = 0; i < predictDays; i++) {
        const d = new Date(lastDate);
        d.setDate(d.getDate() + i + 1);
        const x = historicalDays + i;
        const predPlays = Math.max(0, Math.round(playReg.a + playReg.b * x));
        const predEng = Math.max(0, Math.round(engReg.a + engReg.b * x));
        predicted.push({
          date: d.toISOString().split('T')[0],
          plays: predPlays,
          engagement: predEng,
        });
      }

      const trendDirection = (b: number) =>
        Math.abs(b) < 0.01 ? 'stable' : b > 0 ? 'up' : 'down';

      // 置信度：基于历史数据的方差与回归斜率稳定性
      const playMean = playValues.reduce((s, v) => s + v, 0) / (playValues.length || 1);
      const playVariance = playValues.reduce((s, v) => s + Math.pow(v - playMean, 2), 0)
        / (playValues.length || 1);
      const cv = playMean > 0 ? Math.sqrt(playVariance) / playMean : 1;
      const confidence = Math.max(0, Math.min(95, Math.round((1 - cv) * 100)));

      return {
        historical,
        predicted,
        metadata: {
          historicalDays,
          predictDays,
          playTrend: trendDirection(playReg.b),
          engagementTrend: trendDirection(engReg.b),
          confidence,
        },
      };
    } catch (error) {
      this.logger.error(`趋势预测失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * Task 17.1: 归因分析汇总
   *
   * 注：归因模块（attribution）已下线，本方法当前返回空结果以保持 API 契约兼容。
   * 后续如接入新的归因/投放数据源，可在此处重新实现数据聚合逻辑。
   */
  async getAttributionSummary(): Promise<{
    overview: {
      totalImpressions: number;
      totalClicks: number;
      totalLeads: number;
      totalConversions: number;
      totalCost: number;
      totalRevenue: number;
      overallRoi: number;
      avgCtr: number;
      avgConversionRate: number;
    };
    topPerformingContent: Array<{
      contentId: string;
      title: string;
      impressions: number;
      clicks: number;
      conversions: number;
      roi: number;
    }>;
  }> {
    return {
      overview: {
        totalImpressions: 0,
        totalClicks: 0,
        totalLeads: 0,
        totalConversions: 0,
        totalCost: 0,
        totalRevenue: 0,
        overallRoi: 0,
        avgCtr: 0,
        avgConversionRate: 0,
      },
      topPerformingContent: [],
    };
  }

  /**
   * 构建带筛选条件的查询（私有辅助方法）
   */
  private buildFilteredQuery(filters: AnalyticsFilter) {
    const qb = this.trackingRepo.createQueryBuilder('t');
    if (filters.platform) {
      qb.andWhere('t.platform = :platform', { platform: filters.platform });
    }
    if (filters.accountId) {
      qb.andWhere('t.accountId = :accountId', { accountId: filters.accountId });
    }
    if (filters.contentId) {
      qb.andWhere('t.contentId = :contentId', { contentId: filters.contentId });
    }
    if (filters.startDate) {
      qb.andWhere('t.publishedAt >= :startDate', { startDate: new Date(filters.startDate as string) });
    }
    if (filters.endDate) {
      qb.andWhere('t.publishedAt <= :endDate', { endDate: new Date(filters.endDate as string) });
    }
    return qb;
  }
}

/**
 * 分析筛选条件（Task 17.2: 按时间/平台/账号/内容维度筛选）
 */
export interface AnalyticsFilter {
  platform?: string;
  accountId?: string;
  contentId?: string;
  startDate?: string;
  endDate?: string;
}
