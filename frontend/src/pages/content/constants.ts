import type { ContentStatus } from '@/types/content';

/**
 * 内容列表页 — 静态常量映射。
 */

export const statusColors: Record<ContentStatus, string> = {
  draft: 'default',
  pending_review: 'orange',
  published: 'green',
  archived: 'default',
};

export const statusLabels: Record<ContentStatus, string> = {
  draft: '草稿',
  pending_review: '待审核',
  published: '已发布',
  archived: '已归档',
};

export const typeLabels: Record<string, string> = {
  article: '文章',
  image: '图片',
  video: '视频',
  mixed: '混合',
};

export const platformLabels: Record<string, string> = {
  douyin: '抖音',
  xiaohongshu: '小红书',
  wechat_channel: '微信视频号',
};

/** 状态筛选下拉选项。 */
export const STATUS_FILTER_OPTIONS = Object.entries(statusLabels).map(([value, label]) => ({ value, label }));
