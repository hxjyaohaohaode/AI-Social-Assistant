/**
 * Cookie 桥接层任务类型枚举。
 */
export type BridgeTaskType =
  | 'publish'
  | 'crawl_search'
  | 'crawl_detail'
  | 'crawl_creator'
  | 'crawl_comments'
  | 'calibrate'
  | 'cookie_check'
  | 'cookie_login';

/**
 * 桥接任务通信通道。
 * - http: 通过 HTTP API 调用 Python FastAPI
 * - spawn: 通过 spawn 子进程调用 Python CLI
 */
export type BridgeChannel = 'http' | 'spawn';

/**
 * 桥接任务状态。
 */
export type BridgeTaskStatus =
  | 'queued'
  | 'dispatched'
  | 'running'
  | 'success'
  | 'failed'
  | 'timeout';

/**
 * 桥接任务通用接口。
 *
 * 设计意图：
 *   - 统一封装所有发送到 Python 子系统的任务
 *   - taskId 用于全链路追踪（写入 cookie_events.task_id）
 *   - channel 由 TaskDispatcher 根据任务类型自动选择
 *
 * 信息时效: 截至 2026-07-27
 */
export interface BridgeTask<TPayload = Record<string, unknown>> {
  /** 任务 ID（UUID，由 NestJS 端生成） */
  taskId: string;
  /** 任务类型 */
  taskType: BridgeTaskType;
  /** 目标平台 */
  platform: 'douyin' | 'xiaohongshu' | 'wechat_channel';
  /** 目标账号名 */
  account: string;
  /** 任务负载（因 taskType 而异） */
  payload: TPayload;
  /** 通信通道（由 dispatcher 选择） */
  channel?: BridgeChannel;
  /** 超时时间（毫秒，默认 180000=3 分钟） */
  timeoutMs?: number;
  /** 重试次数（已重试） */
  retryCount?: number;
  /** 最大重试次数（默认 3） */
  maxRetries?: number;
  /** 关联的发布记录 ID（若任务与发布相关） */
  publishRecordId?: string;
  /** 创建时间戳 */
  createdAt: number;
}

/**
 * 桥接任务结果。
 */
export interface BridgeTaskResult<TData = unknown> {
  taskId: string;
  taskType: BridgeTaskType;
  status: BridgeTaskStatus;
  success: boolean;
  data?: TData;
  error?: string;
  durationMs: number;
  channel: BridgeChannel;
}

/**
 * Webhook 回调载荷（Python 子系统 → NestJS）。
 *
 * 设计意图：
 *   - Python 子系统在任务完成后主动 POST 到 NestJS 的 webhook 端点
 *   - 通过 HMAC-SHA256 签名 + 时间戳 + Nonce 防篡改
 *   - event_type 与 cookie_events.event_type 字段对齐
 *
 * 信息时效: 截至 2026-07-27
 */
export interface WebhookPayload<TData = unknown> {
  /** 事件类型 */
  event_type: string;
  /** 严重级别 */
  severity: 'info' | 'warning' | 'error' | 'critical';
  /** 任务 ID（与 BridgeTask.taskId 对应） */
  task_id: string | null;
  /** 平台 */
  platform: 'douyin' | 'xiaohongshu' | 'wechat_channel';
  /** 账号名 */
  account: string | null;
  /** 事件标题 */
  title: string;
  /** 事件详情 */
  detail: string;
  /** 事件数据（因 event_type 而异） */
  data: TData;
  /** 事件发生时间（ISO 8601） */
  occurred_at: string;
  /** 签名时间戳（Unix 毫秒） */
  timestamp: number;
  /** 签名 Nonce（随机字符串，防重放） */
  nonce: string;
  /** HMAC-SHA256 签名 */
  signature: string;
}
