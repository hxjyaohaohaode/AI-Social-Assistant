/**
 * 矩阵发布手动调度 — 静态常量。
 */

/** 日历显示的日期范围（默认未来 7 天） */
export const CALENDAR_DAYS = 7;

/** 每天显示的时段（8 点到 22 点，共 15 个槽） */
export const SLOT_START_HOUR = 8;
export const SLOT_END_HOUR = 22;

/** 平台标签（单字符显示） */
export const PLATFORM_LABEL: Record<string, string> = {
  douyin: '抖',
  xiaohongshu: '红',
  wechat_channel: '视',
};

/** 内容类型标签映射。 */
export const CONTENT_TYPE_LABEL: Record<string, string> = {
  video: '视频',
  image: '图片',
  article: '文章',
};
