import { get } from './api';
import api from './api';
import type {
  DashboardOverview,
  AnalyticsResult,
  TrendData,
  TrendPeriod,
  RankingItem,
  AnomalyDataItem,
  PlatformDistributionItem,
  AccountHealthSummary,
  DataTrackingRecord,
  TrackingRecordsQuery,
  TrackingOverview,
  AnalyticsFilter,
  ConversionData,
  RoiData,
  CompetitorData,
  TrendPredictionData,
  AttributionSummaryData,
} from '@/types/dashboard';

/** AI 洞察项（字段对齐后端 AiInsightItem） */
export interface AiInsightItem {
  id?: string;
  type: 'opportunity' | 'warning' | 'suggestion';
  title: string;
  content: string;
}

export function getOverview() {
  return get<AnalyticsResult<DashboardOverview>>('/dashboard/overview');
}

const periodToDays: Record<TrendPeriod, number> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
};

export function getTrends(period: TrendPeriod) {
  const days = periodToDays[period];
  return get<TrendData>('/dashboard/trends', { params: { days } });
}

export function getRanking(params?: { limit?: number; platform?: string }) {
  return get<RankingItem[]>('/dashboard/ranking', { params });
}

export function getAnomalies(params?: { days?: number; threshold?: number }) {
  return get<AnomalyDataItem[]>('/dashboard/anomalies', { params });
}

export function getPlatformDistribution() {
  return get<PlatformDistributionItem[]>('/dashboard/platform-distribution');
}

export function getAccountHealth() {
  return get<AccountHealthSummary>('/dashboard/account-health');
}

/**
 * 导出报表 PDF
 *
 * 后端返回 application/pdf 二进制流，此处用 responseType: 'blob' 接收。
 * 响应拦截器返回 response.data，配合 blob 类型直接得到 Blob 对象。
 */
export async function exportReportPdf(type: 'weekly' | 'monthly'): Promise<Blob> {
  const blob = await api.get(`/dashboard/reports/${type}/pdf`, { responseType: 'blob' });
  return blob as unknown as Blob;
}

/** 获取 AI 智能洞察（基于后端 LLM 真实分析） */
export function getAiInsights() {
  return get<AiInsightItem[]>('/dashboard/ai-insights');
}

// ============ Task 7.3: 数据追踪记录接口 ============

/**
 * 获取数据追踪记录列表
 *
 * 对接后端 GET /api/dashboard/tracking-records
 * 支撑"发布 → 数据回传"链路的数据展示
 */
export function getTrackingRecords(params?: TrackingRecordsQuery) {
  return get<{ items: DataTrackingRecord[]; total: number }>('/dashboard/tracking-records', { params });
}

/**
 * 获取数据追踪汇总指标
 *
 * 对接后端 GET /api/dashboard/tracking-overview
 * 返回总播放/互动/粉丝及按平台分组数据，用于数据中心首屏卡片
 */
export function getTrackingOverview() {
  return get<AnalyticsResult<TrackingOverview>>('/dashboard/tracking-overview');
}

// ============ Task 17.1: 多维度高级分析接口 ============

/**
 * Task 17.1: 转化率分析
 *
 * 对接后端 GET /api/dashboard/conversion
 * 返回播放→互动/互动→粉丝/播放→粉丝转化率，支持筛选
 */
export function getConversion(filters?: AnalyticsFilter) {
  return get<ConversionData>('/dashboard/conversion', { params: filters });
}

/**
 * Task 17.1: ROI 投入产出分析
 *
 * 对接后端 GET /api/dashboard/roi
 * 返回总投入/总产出/ROI 和按平台分组数据
 */
export function getRoi(filters?: AnalyticsFilter) {
  return get<RoiData>('/dashboard/roi', { params: filters });
}

/**
 * Task 17.1: 竞品对比分析
 *
 * 对接后端 GET /api/dashboard/competitor
 * 返回 Top N 账号的关键指标对比
 */
export function getCompetitor(filters?: AnalyticsFilter & { topN?: number }) {
  return get<CompetitorData>('/dashboard/competitor', { params: filters });
}

/**
 * Task 17.1: 趋势预测分析
 *
 * 对接后端 GET /api/dashboard/trend-prediction
 * 基于历史 N 天数据，使用线性回归预测未来 7 天趋势
 */
export function getTrendPrediction(params?: { historicalDays?: number; predictDays?: number }) {
  return get<TrendPredictionData>('/dashboard/trend-prediction', { params });
}

/**
 * Task 17.1: 归因分析汇总
 *
 * 对接后端 GET /api/dashboard/attribution-summary
 * 返回归因概览和高表现内容 Top 10
 */
export function getAttributionSummary() {
  return get<AttributionSummaryData>('/dashboard/attribution-summary');
}

// ============ 任务2：可拖拽看板 4 维度 metrics 接口 ============

/**
 * 任务2.4：可拖拽看板 metrics 数据源
 *
 * 对接后端 GET /api/dashboard/metrics?dimension=content|platform|customer|ai
 * 返回对应维度的指标数据，供 DraggableDashboard 渲染。
 *
 * 后端契约（待联调验证，前端按此结构消费）：
 *   - dimension=content：返回内容总数/今日新增/待审核/AI生成数/草稿数
 *   - dimension=platform：返回总播放/总点赞/总评论/总分享/总收藏/互动率
 *   - dimension=customer：返回新增线索/线索转化率/跟进任务/客服会话/客户满意度
 *   - dimension=ai：返回调用次数/Token消耗/总成本/平均耗时/成功率
 *
 * 信息时效：截至 2026-07-19
 */
/** 四维看板指标响应（Task 2.2；与后端 DashboardMetricsService 契约对齐） */
export interface DashboardMetricItem {
  key: string;
  dimension: DashboardMetricDimension;
  label: string;
  value: number;
  unit?: string;
}

export interface DashboardMetricsPayload {
  dimension: DashboardMetricDimension;
  metrics: DashboardMetricItem[];
  trends?: Array<{ date: string; value: number }>;
  ranking?: Array<{ id: string; label: string; value: number; ratio?: number }>;
  heatmap?: Array<{ dayOfWeek: number; hour: number; value: number }>;
  progress?: { title: string; percent: number; subtitle: string };
}

export type DashboardMetricDimension = 'content' | 'platform' | 'customer' | 'ai';

export function getDashboardMetrics(dimension: DashboardMetricDimension) {
  return get<DashboardMetricsPayload>('/dashboard/metrics', { params: { dimension } });
}

