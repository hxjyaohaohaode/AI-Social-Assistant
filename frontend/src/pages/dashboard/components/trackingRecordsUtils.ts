import type { DataTrackingRecord } from '@/types/dashboard';

/**
 * 数据追踪面板常量与工具（Task 7.3）
 *
 * 设计意图：将平台映射、来源标签、数字格式化等纯数据/工具从
 *   TrackingRecordsPanel 视图中抽离，便于在表格列定义与卡片中复用。
 */

/** 平台显示名映射 */
export const platformLabels: Record<string, string> = {
  douyin: '抖音',
  xiaohongshu: '小红书',
  wechat_channel: '视频号',
  bilibili: 'B站',
};

/**
 * 数据来源标签颜色（使用功能色而非纯硬色）
 *
 * 设计意图：
 *   - mock 来源使用橙色警示色，明确标识为不可信的模拟数据（项目硬约束：严禁 mock 数据）
 *   - platform 为真实平台回传数据，使用青绿表示可信
 *   - manual 为人工录入数据，使用靛青表示
 *   - 未知来源使用默认灰色（不再 fallback 到 mock 标签）
 */
export const sourceTagMap: Record<DataTrackingRecord['source'], { color: string; label: string }> = {
  mock: { color: 'orange', label: '模拟数据' },
  platform: { color: 'green', label: '平台' },
  manual: { color: 'blue', label: '手动' },
};

/** 未知来源的兜底标签（不再 fallback 到 mock） */
export const UNKNOWN_SOURCE_TAG = { color: 'default', label: '未知' };

/** 轮询间隔：5 分钟（300000ms） */
export const TRACKING_POLL_INTERVAL = 5 * 60 * 1000;

/**
 * 数字格式化：超过 10000 显示为 w（万），超过 1000 显示为 k
 * 避免表格中长数字撑开列宽
 */
export const formatNumber = (value: number): string => {
  if (value >= 10000) {
    return `${(value / 10000).toFixed(1)}w`;
  }
  if (value >= 1000) {
    return `${(value / 1000).toFixed(1)}k`;
  }
  return String(value ?? 0);
};
