/**
 * Python 子系统统一响应格式（与 main.py 一致）。
 *
 * 设计意图：
 *   - 所有 FastAPI 接口返回 { code, message, data } 三元组
 *   - code=200 成功；code=202 已受理（异步任务，2026-08-22 契约）
 *   - data 字段为业务数据，结构因接口而异
 *
 * 信息时效: 截至 2026-08-22
 */
export interface PythonApiResponse<T = unknown> {
  code: number;
  message: string;
  data: T;
}

/**
 * 发布受理响应（2026-08-22 异步契约）：POST /publish 立即返回 202 + taskId，
 * 最终结果经 GET /tasks/status 轮询或 Redis Stream webhook 回推。
 */
export interface PythonPublishAccepted {
  status: 'accepted';
  task_id: string;
}

/** 异步任务状态查询响应 */
export interface PythonTaskStatus {
  task_id: string;
  status: 'accepted' | 'success' | 'failed' | 'cancelled';
  /** 终态 success 时为发布结果 */
  result?: PythonPublishResult;
}

/**
 * 发布接口响应数据。
 */
export interface PythonPublishResult {
  success: boolean;
  platform_content_id: string | null;
  platform_content_url: string | null;
  duration_ms: number;
  error_message?: string;
}

/**
 * 爬取接口响应数据。
 */
export interface PythonCrawlResult {
  success: boolean;
  items_count: number;
  items: Array<Record<string, unknown>>;
  duration_ms: number;
  error_message?: string;
}

/**
 * 校准接口响应数据。
 */
export interface PythonCalibrateResult {
  success: boolean;
  records_processed: number;
  divergent_count: number;
  duration_ms: number;
  error_message?: string;
}

/**
 * Cookie 检测接口响应数据。
 */
export interface PythonCookieCheckResult {
  platform: string;
  account: string;
  valid: boolean;
  status: 'valid' | 'invalid' | 'unknown' | 'expired';
  last_check_at: string | null;
  fail_count: number;
}

/**
 * Cookie 登录二维码响应数据。
 */
export interface PythonCookieLoginResult {
  platform: string;
  account: string;
  qr_code_url: string;
  expires_at: string;
}

/**
 * 健康检查响应数据。
 */
export interface PythonHealthResult {
  status: 'healthy' | 'degraded' | 'unhealthy';
  version: string;
  uptime_seconds: number;
  chromium_running: boolean;
  cookies_count: number;
  pending_tasks: number;
}
