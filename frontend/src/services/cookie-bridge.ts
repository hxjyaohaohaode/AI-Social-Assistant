/**
 * Cookie 桥接层前端服务封装。
 *
 * 设计意图：
 *   - 统一封装所有与后端 /cookie-bridge/* 接口的交互
 *   - 类型严格：所有请求参数与响应数据均有 TypeScript 类型定义
 *   - 与后端 cookie-bridge.controller.ts + cookie-management.controller.ts 完全对齐
 *
 * 后端路由（共 17 个接口）：
 *   写入侧（CookieBridgeController）:
 *     - POST /cookie-bridge/publish               Cookie 子系统发布（降级通道）
 *     - POST /cookie-bridge/crawl                 Cookie 子系统爬取
 *     - POST /cookie-bridge/calibrate             触发数据校准
 *     - POST /cookie-bridge/cookie/check          检测 Cookie 有效性
 *     - POST /cookie-bridge/cookie/login          启动扫码登录
 *     - GET  /cookie-bridge/cookie/login/status   查询登录状态
 *     - GET  /cookie-bridge/health                Python 子系统健康
 *     - GET  /cookie-bridge/state                 桥接层状态
 *     - POST /internal/cookie-bridge/webhook      Webhook 回调（内部）
 *
 *   管理侧（CookieManagementController）:
 *     - GET    /cookie-bridge/cookies             Cookie 记录列表
 *     - GET    /cookie-bridge/cookies/:id         Cookie 记录详情
 *     - DELETE /cookie-bridge/cookies/:id         删除 Cookie 记录
 *     - POST   /cookie-bridge/cookies/:id/logout  注销 Cookie
 *     - POST   /cookie-bridge/cookies/:id/refresh 刷新 Cookie 状态
 *     - POST   /cookie-bridge/cookies/login       启动扫码登录
 *     - GET    /cookie-bridge/cookies/login/status 查询登录状态
 *     - GET    /cookie-bridge/events              事件日志列表
 *     - GET    /cookie-bridge/calibrations        校准记录列表
 *     - GET    /cookie-bridge/calibrations/:id    校准记录详情
 *     - GET    /cookie-bridge/publish-records      发布记录列表
 *     - GET    /cookie-bridge/metrics             指标汇总
 *
 * 信息时效: 截至 2026-07-27
 */
import { get, post, del } from './api';

// -------------------- 共享类型 --------------------

export type CookiePlatform = 'douyin' | 'xiaohongshu' | 'wechat_channel';

export type CookieStatus = 'valid' | 'invalid' | 'unknown' | 'expired';

export type CookieLoginMethod = 'qr_code' | 'manual' | 'import';

export type CookieEventType =
  | 'login_qr_generated'
  | 'login_success'
  | 'login_failed'
  | 'login_expired'
  | 'cookie_check_valid'
  | 'cookie_check_invalid'
  | 'publish_started'
  | 'publish_success'
  | 'publish_failed'
  | 'publish_timeout'
  | 'crawl_started'
  | 'crawl_success'
  | 'crawl_failed'
  | 'calibration_divergent'
  | 'calibration_both_failed'
  | 'account_rotated'
  | 'fallback_triggered'
  | 'fallback_recovered';

export type EventSeverity = 'info' | 'warning' | 'error' | 'critical';

export type CalibrationStatus =
  | 'consistent'
  | 'divergent'
  | 'oauth_only'
  | 'cookie_only'
  | 'both_failed';

export type CookiePublishStatus =
  | 'pending'
  | 'running'
  | 'success'
  | 'failed'
  | 'timeout'
  | 'retrying';

export type CookiePublishSource = 'oauth' | 'cookie' | 'cookie_only';

// -------------------- 实体类型 --------------------

export interface CookieRecord {
  id: string;
  platform: CookiePlatform;
  accountName: string;
  cookieJson: string;
  status: CookieStatus;
  platformAccountId: string | null;
  loginMethod: CookieLoginMethod;
  qrCodeImageUrl: string | null;
  expiresAt: string | null;
  lastCheckAt: string | null;
  lastCheckError: string | null;
  checkCount: number;
  failCount: number;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface CookieEvent {
  id: string;
  eventType: CookieEventType;
  severity: EventSeverity;
  platform: CookiePlatform;
  accountName: string | null;
  taskId: string | null;
  publishRecordId: string | null;
  title: string;
  detail: string;
  metadata: Record<string, unknown> | null;
  occurredAt: string;
  createdAt: string;
}

export interface CalibrationRecord {
  id: string;
  publishRecordId: string;
  platformContentId: string | null;
  platform: CookiePlatform;
  accountName: string;
  status: CalibrationStatus;
  oauthData: Record<string, number> | null;
  cookieData: Record<string, number> | null;
  diffDetails: Record<string, { oauth: number; cookie: number; diff_pct: number }> | null;
  maxDiffPct: number;
  diffThreshold: number;
  alertTriggered: boolean;
  alertId: string | null;
  durationMs: number | null;
  errorMessage: string | null;
  calibratedAt: string;
  createdAt: string;
}

export interface CookiePublishRecord {
  id: string;
  taskId: string;
  platform: CookiePlatform;
  accountName: string;
  platformAccountId: string | null;
  contentId: string | null;
  videoPath: string;
  title: string;
  tags: string[] | null;
  scheduledAt: string | null;
  groupId: string | null;
  status: CookiePublishStatus;
  publishSource: CookiePublishSource;
  platformContentId: string | null;
  platformContentUrl: string | null;
  durationMs: number | null;
  publishedAt: string | null;
  errorMessage: string | null;
  retryCount: number;
  oauthResult: {
    success: boolean;
    platformContentId?: string;
    error?: string;
    durationMs?: number;
  } | null;
  cookieResult: {
    success: boolean;
    platformContentId?: string;
    error?: string;
    durationMs?: number;
  } | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface CookieMetrics {
  cookies: {
    total: number;
    byStatus: Record<CookieStatus, number>;
    byPlatform: Record<string, number>;
  };
  events: {
    last24h: {
      total: number;
      bySeverity: Record<EventSeverity, number>;
      fallbackTriggered: number;
      calibrationDivergent: number;
    };
  };
  calibrations: {
    last24h: {
      total: number;
      divergent: number;
      bothFailed: number;
    };
  };
  publishRecords: {
    last24h: {
      total: number;
      success: number;
      failed: number;
      bySource: Record<CookiePublishSource, number>;
    };
  };
}

// -------------------- 请求参数类型 --------------------

export interface ListCookiesParams {
  page?: number;
  pageSize?: number;
  platform?: CookiePlatform;
  status?: CookieStatus;
  keyword?: string;
  orderBy?: 'lastCheckAt' | 'createdAt' | 'expiresAt';
}

export interface ListEventsParams {
  page?: number;
  pageSize?: number;
  eventType?: CookieEventType;
  severity?: EventSeverity;
  platform?: CookiePlatform;
  accountName?: string;
  taskId?: string;
  startTime?: string;
  endTime?: string;
}

export interface ListCalibrationsParams {
  page?: number;
  pageSize?: number;
  status?: CalibrationStatus;
  platform?: CookiePlatform;
  accountName?: string;
  publishRecordId?: string;
  startTime?: string;
  endTime?: string;
}

export interface ListPublishRecordsParams {
  page?: number;
  pageSize?: number;
  platform?: CookiePlatform;
  accountName?: string;
  status?: CookiePublishStatus;
  publishSource?: CookiePublishSource;
  startTime?: string;
  endTime?: string;
}

export interface StartLoginParams {
  platform: CookiePlatform;
  account: string;
}

export interface CheckLoginParams {
  platform: CookiePlatform;
  account: string;
}

export interface CheckCookieParams {
  platform: CookiePlatform;
  account: string;
  forceRefresh?: boolean;
}

export interface PublishTaskParams {
  platform: CookiePlatform;
  account: string;
  videoPath: string;
  title: string;
  tags?: string[];
  scheduledAt?: string;
  groupId?: string;
  contentId?: string;
  forceSource?: CookiePublishSource;
}

export interface CrawlTaskParams {
  platform: CookiePlatform;
  crawlType: 'search' | 'detail' | 'creator' | 'comments';
  account?: string;
  keyword?: string;
  contentUrl?: string;
  creatorId?: string;
  limit?: number;
  offset?: number;
}

export interface CalibrateTaskParams {
  publishRecordId?: string;
  platform?: CookiePlatform;
  account?: string;
  force?: boolean;
}

// -------------------- 响应类型 --------------------

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface BridgeTaskResult<T = unknown> {
  taskId: string;
  taskType: string;
  status: 'success' | 'failed' | 'pending' | 'running';
  success: boolean;
  data?: T;
  error?: string;
  durationMs: number;
  channel: 'http' | 'spawn';
}

export interface CookieCheckResult {
  success: boolean;
  platform: CookiePlatform;
  account: string;
  status: CookieStatus;
  expires_at?: string;
  last_check_at?: string;
  error_message?: string;
  cached?: boolean;
}

export interface CookieLoginResult {
  success: boolean;
  platform: CookiePlatform;
  account: string;
  qr_code_url?: string;
  qr_code_image?: string;
  expires_at?: string;
  error_message?: string;
}

export interface CookieLoginStatus {
  logged_in: boolean;
  status: string;
  expires_at?: string;
}

export interface BridgeHealthResult {
  success: boolean;
  status: string;
  version?: string;
  services?: Record<string, string>;
  uptime?: number;
  error_message?: string;
}

export interface BridgeStateResult {
  circuitBreaker: {
    state: string;
    failureCount: number;
  };
  spawnRunner: {
    runningCount: number;
  };
}

// -------------------- API 函数 --------------------

/**
 * Cookie 记录管理 API
 */
export const cookieApi = {
  /** 分页查询 Cookie 记录 */
  listCookies(params: ListCookiesParams = {}) {
    return get<PaginatedResult<CookieRecord>>('/cookie-bridge/cookies', { params });
  },

  /** Cookie 记录详情 */
  getCookie(id: string) {
    return get<CookieRecord>(`/cookie-bridge/cookies/${id}`);
  },

  /** 删除 Cookie 记录 */
  deleteCookie(id: string) {
    return del<{ deleted: boolean; id: string }>(`/cookie-bridge/cookies/${id}`);
  },

  /** 注销 Cookie（标记失效，保留记录） */
  logoutCookie(id: string) {
    return post<{ loggedOut: boolean; id: string }>(`/cookie-bridge/cookies/${id}/logout`);
  },

  /** 强制刷新 Cookie 状态 */
  refreshCookie(id: string) {
    return post<CookieCheckResult>(`/cookie-bridge/cookies/${id}/refresh`);
  },

  /** 启动扫码登录 */
  startLogin(params: StartLoginParams) {
    return post<CookieLoginResult>('/cookie-bridge/cookies/login', undefined, { params });
  },

  /** 查询登录状态 */
  checkLogin(params: CheckLoginParams) {
    return get<CookieLoginStatus>('/cookie-bridge/cookies/login/status', { params });
  },

  /** 检测 Cookie 有效性 */
  checkCookie(params: CheckCookieParams) {
    return post<CookieCheckResult>('/cookie-bridge/cookie/check', params);
  },
};

/**
 * 事件日志 API
 */
export const cookieEventApi = {
  /** 分页查询事件日志 */
  listEvents(params: ListEventsParams = {}) {
    return get<PaginatedResult<CookieEvent>>('/cookie-bridge/events', { params });
  },
};

/**
 * 校准记录 API
 */
export const cookieCalibrationApi = {
  /** 分页查询校准记录 */
  listCalibrations(params: ListCalibrationsParams = {}) {
    return get<PaginatedResult<CalibrationRecord>>('/cookie-bridge/calibrations', { params });
  },

  /** 校准记录详情 */
  getCalibration(id: string) {
    return get<CalibrationRecord>(`/cookie-bridge/calibrations/${id}`);
  },

  /** 手动触发校准 */
  triggerCalibration(params: CalibrateTaskParams) {
    return post<BridgeTaskResult>('/cookie-bridge/calibrate', params);
  },
};

/**
 * 发布记录 API（追踪降级事件）
 */
export const cookiePublishRecordApi = {
  /** 分页查询 Cookie 桥接层发布记录 */
  listPublishRecords(params: ListPublishRecordsParams = {}) {
    return get<PaginatedResult<CookiePublishRecord>>('/cookie-bridge/publish-records', { params });
  },
};

/**
 * 指标与状态 API
 */
export const cookieMetricsApi = {
  /** 获取全局指标（仪表盘用） */
  getMetrics() {
    return get<CookieMetrics>('/cookie-bridge/metrics');
  },

  /** Python 子系统健康检查 */
  health() {
    return get<BridgeHealthResult>('/cookie-bridge/health');
  },

  /** 桥接层状态（熔断器 + spawn 通道） */
  state() {
    return get<BridgeStateResult>('/cookie-bridge/state');
  },
};

/**
 * 任务分发 API（手动触发降级发布/爬取）
 *
 * 注意：通常由后端 publish.processor.ts 自动触发，前端仅在调试/紧急场景使用。
 */
export const cookieTaskApi = {
  /** 触发 Cookie 发布 */
  publish(params: PublishTaskParams) {
    return post<BridgeTaskResult>('/cookie-bridge/publish', params);
  },

  /** 触发 Cookie 爬取 */
  crawl(params: CrawlTaskParams) {
    return post<BridgeTaskResult>('/cookie-bridge/crawl', params);
  },
};

// -------------------- 默认导出（聚合） --------------------

export default {
  cookies: cookieApi,
  events: cookieEventApi,
  calibrations: cookieCalibrationApi,
  publishRecords: cookiePublishRecordApi,
  metrics: cookieMetricsApi,
  tasks: cookieTaskApi,
};
