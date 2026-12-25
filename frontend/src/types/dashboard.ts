export interface DashboardOverview {
  totalContents: number;
  publishedContents: number;
  draftContents?: number;
  totalAccounts: number;
  activeAccounts: number;
  totalPublishRecords: number;
  publishedRecords: number;
  failedRecords: number;
  avgEngagementRate: number;
}

/**
 * 统一分析结果类型（P0-09: 禁止 mock 数据）
 *
 * 平台 API 失败或数据不可用时，data 为 null，error 说明原因，partial=true。
 * 聚合时部分维度不可用时，data 可能仍有值，但 partial=true 且列出受影响维度。
 * 前端依据 partial 与 affectedDimensions 展示"部分数据不可用"横幅。
 */
export interface AnalyticsResult<T> {
  data: T | null;
  error?: string;
  partial: boolean;
  /** 受影响的维度/平台列表（partial=true 时有值） */
  affectedDimensions?: string[];
}

export interface TrendData {
  dates: string[];
  publishCounts: number[];
  engagementRates: number[];
}

export type TrendPeriod = '7d' | '30d' | '90d';

export interface AnomalyDataItem {
  c_id: string;
  c_title: string;
  s_engagement_rate: number;
  s_updated_at: string;
}

export interface RankingItem {
  rank: number;
  contentId: string;
  title: string;
  platform: string;
  contentType: string;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  engagementRate: number;
  publishedAt: string;
}

export interface PlatformDistributionItem {
  platform: string;
  count: number;
}

export interface AccountHealthSummary {
  total: number;
  active: number;
  expired: number;
  disabled: number;
  banned: number;
  avgHealthScore: number;
}

// ==================== Task 7.3: 数据追踪记录 ====================

/**
 * 单条内容指标数据
 * 字段对齐后端 DataTrackingRecordEntity.metrics
 */
export interface TrackingMetrics {
  plays: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  followers: number;
}

/**
 * 数据追踪记录
 * 字段对齐后端 DataTrackingRecordEntity（按"发布事件"粒度）
 * 支撑"发布 → 数据回传 → 选题优化"闭环链路
 */
export interface DataTrackingRecord {
  id: string;
  publishRecordId: string;
  contentId: string;
  contentTitle: string | null;
  platform: string;
  accountId: string | null;
  accountName: string | null;
  platformPostId: string | null;
  publishedAt: string;
  metrics: TrackingMetrics;
  source: 'mock' | 'platform' | 'manual';
  lastUpdated: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * 追踪记录查询参数
 * 字段对齐后端 ListTrackingRecordsOptions
 */
export interface TrackingRecordsQuery {
  platform?: string;
  contentId?: string;
  startDate?: string;
  endDate?: string;
  page?: number;
  pageSize?: number;
}

/**
 * 数据追踪汇总指标
 * 字段对齐后端 AnalyticsService.getTrackingOverview 返回结构
 * 用于数据中心首屏卡片与平台分组图表
 */
export interface TrackingOverview {
  totalPlays: number;
  totalLikes: number;
  totalComments: number;
  totalShares: number;
  totalSaves: number;
  totalFollowers: number;
  totalRecords: number;
  byPlatform: Array<{
    platform: string;
    plays: number;
    engagement: number;
    records: number;
  }>;
}

// ==================== Task 17.1: 多维度高级分析类型 ====================

/** 分析筛选条件（Task 17.2: 按时间/平台/账号/内容维度筛选） */
export interface AnalyticsFilter {
  platform?: string;
  accountId?: string;
  contentId?: string;
  startDate?: string;
  endDate?: string;
}

/** 转化率分析数据 */
export interface ConversionData {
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
}

/** ROI 分析数据 */
export interface RoiData {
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
}

/** 竞品对比数据 */
export interface CompetitorData {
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
}

/** 趋势预测数据 */
export interface TrendPredictionData {
  historical: Array<{ date: string; plays: number; engagement: number }>;
  predicted: Array<{ date: string; plays: number; engagement: number }>;
  metadata: {
    historicalDays: number;
    predictDays: number;
    playTrend: 'up' | 'down' | 'stable';
    engagementTrend: 'up' | 'down' | 'stable';
    confidence: number;
  };
}

/** 归因分析汇总数据 */
export interface AttributionSummaryData {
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
}
