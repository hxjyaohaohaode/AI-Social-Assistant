import type { LeadPlatform, LeadStatus, LeadSourceType } from '@/types/leads';

/**
 * AI 获客引擎 — 静态常量映射。
 */

export const platformLabels: Record<LeadPlatform, string> = {
  douyin: '抖音',
  xiaohongshu: '小红书',
  wechat_channel: '视频号',
  other: '其他',
};

export const statusLabels: Record<LeadStatus, string> = {
  new: '新线索',
  contacted: '已联系',
  qualified: '已确认',
  converted: '已转化',
  lost: '已流失',
};

export const statusColors: Record<LeadStatus, string> = {
  new: 'blue',
  contacted: 'processing',
  qualified: 'orange',
  converted: 'green',
  lost: 'default',
};

export const sourceTypeLabels: Partial<Record<LeadSourceType, string>> = {
  comment: '评论',
  direct_message: '私信',
  follow: '关注',
  form: '表单',
  profile: '主页',
};

/** 平台筛选下拉选项。 */
export const PLATFORM_FILTER_OPTIONS = Object.entries(platformLabels).map(([value, label]) => ({ value, label }));

/** 状态筛选下拉选项。 */
export const STATUS_FILTER_OPTIONS = Object.entries(statusLabels).map(([value, label]) => ({ value, label }));

/** 意图标签颜色映射。 */
export const intentColorMap: Record<string, string> = {
  high: 'green',
  medium: 'orange',
  low: 'red',
  unknown: 'default',
};

/** 意图标签文案映射。 */
export const intentLabelMap: Record<string, string> = {
  high: '高',
  medium: '中',
  low: '低',
  unknown: '未知',
};
