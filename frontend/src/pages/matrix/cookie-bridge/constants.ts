/**
 * Cookie 桥接层管理页 — 常量映射。
 *
 * 设计意图：
 *   - 平台 / Cookie 状态 / 事件级别 / 校准状态 / 发布来源 的中文文案与 Tag 颜色映射
 *   - 被多个 Tab 组件共享，集中维护避免多处硬编码
 */
import type {
  CalibrationStatus,
  CookiePlatform,
  CookiePublishSource,
  CookieStatus,
  EventSeverity,
} from '@/services/cookie-bridge';

export const PLATFORM_LABEL: Record<CookiePlatform, string> = {
  douyin: '抖音',
  xiaohongshu: '小红书',
  wechat_channel: '视频号',
};

export const PLATFORM_COLOR: Record<CookiePlatform, string> = {
  douyin: 'magenta',
  xiaohongshu: 'red',
  wechat_channel: 'green',
};

export const COOKIE_STATUS_LABEL: Record<CookieStatus, string> = {
  valid: '有效',
  invalid: '失效',
  unknown: '未知',
  expired: '即将过期',
};

export const COOKIE_STATUS_COLOR: Record<CookieStatus, string> = {
  valid: 'success',
  invalid: 'error',
  unknown: 'default',
  expired: 'warning',
};

export const EVENT_SEVERITY_COLOR: Record<EventSeverity, string> = {
  info: 'blue',
  warning: 'orange',
  error: 'red',
  critical: 'magenta',
};

export const EVENT_SEVERITY_LABEL: Record<EventSeverity, string> = {
  info: '信息',
  warning: '警告',
  error: '错误',
  critical: '严重',
};

export const CALIBRATION_STATUS_LABEL: Record<CalibrationStatus, string> = {
  consistent: '数据一致',
  divergent: '数据差异',
  oauth_only: '仅 OAuth 可用',
  cookie_only: '仅 Cookie 可用',
  both_failed: '双源失败',
};

export const CALIBRATION_STATUS_COLOR: Record<CalibrationStatus, string> = {
  consistent: 'success',
  divergent: 'warning',
  oauth_only: 'blue',
  cookie_only: 'cyan',
  both_failed: 'error',
};

export const PUBLISH_SOURCE_LABEL: Record<CookiePublishSource, string> = {
  oauth: 'OAuth 主链路',
  cookie: 'Cookie 降级',
  cookie_only: 'Cookie 专用',
};

export const PUBLISH_SOURCE_COLOR: Record<CookiePublishSource, string> = {
  oauth: 'blue',
  cookie: 'orange',
  cookie_only: 'cyan',
};
