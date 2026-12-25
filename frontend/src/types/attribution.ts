export interface GeoOptimizeParams {
  contentId: string;
  platform: string;
  keywords?: string[];
}

export interface GeoOptimizeResult {
  originalContent: string;
  optimizedContent: string;
  seoScore: number;
  geoScore: number;
  suggestions: string[];
}

export interface SmartSchedulerSuggestParams {
  accountIds: string[];
  contentId?: string;
  dateRange?: { start: string; end: string };
}

export interface SmartSchedulerSuggestion {
  accountId: string;
  accountName: string;
  platform: string;
  suggestedTimes: SuggestedTime[];
}

export interface SuggestedTime {
  time: string;
  score: number;
  reason: string;
}

export interface AttributionData {
  contentId: string;
  attributionChain: AttributionNode[];
  summary: AttributionSummary;
}

export interface AttributionNode {
  id: string;
  type: 'content' | 'ad' | 'seo' | 'social' | 'direct';
  name: string;
  contribution: number;
  platform?: string;
  parentIds: string[];
}

export interface AttributionSummary {
  totalConversions: number;
  totalRevenue: number;
  topChannel: string;
  topChannelContribution: number;
}

/**
 * 多触点归因模型类型
 * 与后端 AttributionModelType 保持一致
 */
export type AttributionModelType =
  | 'first_touch'
  | 'last_touch'
  | 'linear'
  | 'time_decay'
  | 'data_driven';

/** 多触点归因计算参数 */
export interface ComputeAttributionParams {
  userId: string;
  model: AttributionModelType;
  startDate?: string;
  endDate?: string;
}

/** 归因计算结果中的渠道贡献项 */
export interface AttributionContributionItem {
  channel: string;
  platform?: string;
  contribution: number;
  conversions: number;
  revenue?: number;
}

/** 多触点归因计算结果 */
export interface ComputeAttributionResult {
  userId: string;
  model: AttributionModelType;
  totalConversions: number;
  totalRevenue: number;
  contributions: AttributionContributionItem[];
  startDate?: string;
  endDate?: string;
}
