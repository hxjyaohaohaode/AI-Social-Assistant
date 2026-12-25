import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ContentEntity } from '../content/entities/content.entity';
import { ContentStatEntity } from '../content/entities/content-stat.entity';
import { DataTrackingRecordEntity } from './data-tracking-record.entity';
import { LeadEntity } from '../lead-engine/lead.entity';
import { ModelCallLogEntity } from '../model-config/entities/model-call-log.entity';

/**
 * 可拖拽看板四维指标服务（Task 2.2 / H-04，对接前端 useDashboardMetrics 契约）
 *
 * 设计意图：
 * 1. 全部指标为真实 SQL 聚合（禁止 mock）；无数据源的指标不返回（前端渲染空态），
 *    绝不伪造数值。
 * 2. 响应契约：{ dimension, metrics: MetricValue[], trends?, ranking?, heatmap?, progress? }
 *    与前端 pages/dashboard/components/draggable/types.ts 对齐。
 * 3. 每个维度内部子查询互相独立 try-catch（沿用 getOverview 的 partial 策略精神）：
 *    单个子指标失败不拖垮整个维度，缺失项直接省略。
 *
 * 信息时效：截至 2026-08-14
 */

export type MetricDimension = 'content' | 'platform' | 'customer' | 'ai';

export interface MetricValue {
  key: string;
  dimension: MetricDimension;
  label: string;
  value: number;
  unit?: string;
}

export interface TrendPoint { date: string; value: number }
export interface RankingItem { id: string; label: string; value: number; ratio?: number }
export interface HeatmapCell { dayOfWeek: number; hour: number; value: number }

export interface DashboardMetricsResponse {
  dimension: MetricDimension;
  metrics: MetricValue[];
  trends?: TrendPoint[];
  ranking?: RankingItem[];
  heatmap?: HeatmapCell[];
  progress?: { title: string; percent: number; subtitle: string };
}

@Injectable()
export class DashboardMetricsService {
  private readonly logger = new Logger(DashboardMetricsService.name);

  constructor(
    @InjectRepository(ContentEntity)
    private readonly contentRepo: Repository<ContentEntity>,
    @InjectRepository(ContentStatEntity)
    private readonly statRepo: Repository<ContentStatEntity>,
    @InjectRepository(DataTrackingRecordEntity)
    private readonly trackingRepo: Repository<DataTrackingRecordEntity>,
    @InjectRepository(LeadEntity)
    private readonly leadRepo: Repository<LeadEntity>,
    @InjectRepository(ModelCallLogEntity)
    private readonly callLogRepo: Repository<ModelCallLogEntity>,
  ) {}

  async getMetrics(dimension: string): Promise<DashboardMetricsResponse> {
    if (dimension !== 'content' && dimension !== 'platform' && dimension !== 'customer' && dimension !== 'ai') {
      throw new BadRequestException('dimension 仅支持 content|platform|customer|ai');
    }
    switch (dimension) {
      case 'content': return this.getContentMetrics();
      case 'platform': return this.getPlatformMetrics();
      case 'customer': return this.getCustomerMetrics();
      case 'ai': return this.getAiMetrics();
    }
  }

  /** 内容维度：总量/今日新增/待审核/已发布/草稿 + 内容播放 Top5 */
  private async getContentMetrics(): Promise<DashboardMetricsResponse> {
    const metrics: MetricValue[] = [];
    try {
      const row = await this.contentRepo.createQueryBuilder('c')
        .select('COUNT(c.id)', 'total')
        .addSelect(`SUM(CASE WHEN c.created_at >= CURRENT_DATE THEN 1 ELSE 0 END)`, 'todayNew')
        .addSelect(`SUM(CASE WHEN c.status = 'pending_review' THEN 1 ELSE 0 END)`, 'pending')
        .addSelect(`SUM(CASE WHEN c.status = 'published' THEN 1 ELSE 0 END)`, 'published')
        .addSelect(`SUM(CASE WHEN c.status = 'draft' THEN 1 ELSE 0 END)`, 'draft')
        .getRawOne();
      const dim: MetricDimension = 'content';
      metrics.push(
        { key: 'total', dimension: dim, label: '内容总数', value: Number(row?.total) || 0 },
        { key: 'today_new', dimension: dim, label: '今日新增', value: Number(row?.todayNew) || 0 },
        { key: 'pending_review', dimension: dim, label: '待审核', value: Number(row?.pending) || 0 },
        { key: 'published', dimension: dim, label: '已发布', value: Number(row?.published) || 0 },
        { key: 'draft', dimension: dim, label: '草稿数', value: Number(row?.draft) || 0 },
      );
    } catch (err) {
      this.logger.warn(`看板-内容维度统计失败: ${(err as Error).message}`);
    }

    let ranking: RankingItem[] | undefined;
    try {
      const rows = await this.statRepo.createQueryBuilder('s')
        .innerJoin(ContentEntity, 'c', 'c.id = s.content_id')
        .select('s.content_id', 'id')
        .addSelect('c.title', 'title')
        .addSelect('s.views', 'views')
        .orderBy('s.views', 'DESC')
        .limit(5)
        .getRawMany();
      const max = Math.max(1, ...rows.map((r) => Number(r.views) || 0));
      ranking = rows.map((r) => ({
        id: String(r.id),
        label: String(r.title || r.id),
        value: Number(r.views) || 0,
        ratio: (Number(r.views) || 0) / max,
      }));
    } catch (err) {
      this.logger.warn(`看板-内容排行失败: ${(err as Error).message}`);
    }

    return { dimension: 'content', metrics, ...(ranking ? { ranking } : {}) };
  }

  /** 平台维度：五项互动总量 + 平均互动率 + 近 7 天播放趋势 */
  private async getPlatformMetrics(): Promise<DashboardMetricsResponse> {
    const dim: MetricDimension = 'platform';
    const metrics: MetricValue[] = [];
    try {
      const row = await this.statRepo.createQueryBuilder('s')
        .select('COALESCE(SUM(s.views), 0)', 'views')
        .addSelect('COALESCE(SUM(s.likes), 0)', 'likes')
        .addSelect('COALESCE(SUM(s.comments), 0)', 'comments')
        .addSelect('COALESCE(SUM(s.shares), 0)', 'shares')
        .addSelect('COALESCE(SUM(s.saves), 0)', 'saves')
        .addSelect('COALESCE(AVG(s.engagement_rate), 0)', 'engagement')
        .getRawOne();
      metrics.push(
        { key: 'total_views', dimension: dim, label: '总播放', value: Number(row?.views) || 0 },
        { key: 'total_likes', dimension: dim, label: '总点赞', value: Number(row?.likes) || 0 },
        { key: 'total_comments', dimension: dim, label: '总评论', value: Number(row?.comments) || 0 },
        { key: 'total_shares', dimension: dim, label: '总分享', value: Number(row?.shares) || 0 },
        { key: 'total_saves', dimension: dim, label: '总收藏', value: Number(row?.saves) || 0 },
        { key: 'engagement_rate', dimension: dim, label: '平均互动率', value: Number(row?.engagement) || 0, unit: '%' },
      );
    } catch (err) {
      this.logger.warn(`看板-平台维度统计失败: ${(err as Error).message}`);
    }

    let trends: TrendPoint[] | undefined;
    try {
      const rows = await this.trackingRepo.createQueryBuilder('t')
        .select(`TO_CHAR(DATE(t.last_updated), 'YYYY-MM-DD')`, 'date')
        .addSelect(`COALESCE(SUM((t.metrics->>'plays')::numeric), 0)`, 'plays')
        .where(`t.last_updated >= CURRENT_DATE - INTERVAL '6 days'`)
        .andWhere(`t.source <> 'mock'`)
        .groupBy(`DATE(t.last_updated)`)
        .orderBy(`DATE(t.last_updated)`, 'ASC')
        .getRawMany();
      trends = rows.map((r) => ({ date: String(r.date), value: Number(r.plays) || 0 }));
    } catch (err) {
      this.logger.warn(`看板-互动趋势失败: ${(err as Error).message}`);
    }

    return { dimension: 'platform', metrics, ...(trends ? { trends } : {}) };
  }

  /** 客户维度：线索总量/近30天新增/已转化/平均分 + 转化率进度环 */
  private async getCustomerMetrics(): Promise<DashboardMetricsResponse> {
    const dim: MetricDimension = 'customer';
    const metrics: MetricValue[] = [];
    let total = 0;
    let converted = 0;
    try {
      const row = await this.leadRepo.createQueryBuilder('l')
        .select('COUNT(l.id)', 'total')
        .addSelect(`SUM(CASE WHEN l.created_at >= CURRENT_DATE - INTERVAL '29 days' THEN 1 ELSE 0 END)`, 'new30d')
        .addSelect(`SUM(CASE WHEN l.status = 'converted' THEN 1 ELSE 0 END)`, 'converted')
        .addSelect('COALESCE(AVG(l.score), 0)', 'avgScore')
        .getRawOne();
      total = Number(row?.total) || 0;
      converted = Number(row?.converted) || 0;
      metrics.push(
        { key: 'total_leads', dimension: dim, label: '线索总量', value: total },
        { key: 'new_leads_30d', dimension: dim, label: '近30天新增', value: Number(row?.new30d) || 0 },
        { key: 'converted', dimension: dim, label: '已转化', value: converted },
        { key: 'avg_score', dimension: dim, label: '平均评分', value: Math.round((Number(row?.avgScore) || 0) * 10) / 10 },
      );
    } catch (err) {
      this.logger.warn(`看板-客户维度统计失败: ${(err as Error).message}`);
    }

    const percent = total > 0 ? Math.round((converted / total) * 100) : 0;
    return {
      dimension: 'customer',
      metrics,
      progress: {
        title: '线索转化率',
        percent,
        subtitle: `已转化 ${converted} / ${total}`,
      },
    };
  }

  /** AI 维度：调用量/Token/成本/耗时/成功率 + 调用活跃时段热力图 */
  private async getAiMetrics(): Promise<DashboardMetricsResponse> {
    const dim: MetricDimension = 'ai';
    const metrics: MetricValue[] = [];
    try {
      const row = await this.callLogRepo.createQueryBuilder('l')
        .select('COUNT(l.id)', 'calls')
        .addSelect('COALESCE(SUM(l.total_tokens), 0)', 'tokens')
        .addSelect('COALESCE(SUM(l.cost), 0)', 'cost')
        .addSelect('COALESCE(AVG(l.duration), 0)', 'avgDuration')
        .addSelect(`SUM(CASE WHEN l.status = 'success' THEN 1 ELSE 0 END)`, 'success')
        .getRawOne();
      const calls = Number(row?.calls) || 0;
      const success = Number(row?.success) || 0;
      metrics.push(
        { key: 'total_calls', dimension: dim, label: '调用次数', value: calls },
        { key: 'total_tokens', dimension: dim, label: 'Token 消耗', value: Number(row?.tokens) || 0 },
        { key: 'total_cost', dimension: dim, label: '总成本', value: Math.round((Number(row?.cost) || 0) * 10000) / 10000, unit: '元' },
        { key: 'avg_duration', dimension: dim, label: '平均耗时', value: Math.round(Number(row?.avgDuration) || 0), unit: 'ms' },
        { key: 'success_rate', dimension: dim, label: '成功率', value: calls > 0 ? Math.round((success / calls) * 100) : 0, unit: '%' },
      );
    } catch (err) {
      this.logger.warn(`看板-AI维度统计失败: ${(err as Error).message}`);
    }

    let heatmap: HeatmapCell[] | undefined;
    try {
      const rows = await this.callLogRepo.createQueryBuilder('l')
        .select('EXTRACT(DOW FROM l.created_at)', 'dow')
        .addSelect('EXTRACT(HOUR FROM l.created_at)', 'hour')
        .addSelect('COUNT(l.id)', 'calls')
        .groupBy(`EXTRACT(DOW FROM l.created_at), EXTRACT(HOUR FROM l.created_at)`)
        .getRawMany();
      heatmap = rows.map((r) => ({
        // PG DOW：0=周日 → 前端契约 0=周一，做偏移换算
        dayOfWeek: ((Number(r.dow) + 6) % 7),
        hour: Number(r.hour),
        value: Number(r.calls) || 0,
      }));
    } catch (err) {
      this.logger.warn(`看板-AI活跃时段失败: ${(err as Error).message}`);
    }

    return { dimension: 'ai', metrics, ...(heatmap ? { heatmap } : {}) };
  }
}