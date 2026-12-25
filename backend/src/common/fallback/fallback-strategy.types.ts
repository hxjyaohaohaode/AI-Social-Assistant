/**
 * 兜底矩阵声明式策略模型（deep-harden-fallback-matrix Wave 4 / Task 3.1）
 *
 * 设计意图：
 *   1. 以"层（Layer）→ 主链路 + 兜底链 → 策略参数"三元组声明每个关键依赖的完整降级方案，
 *      替代此前散落在 cookie-bridge / circuit-breaker / spawn 降级中的隐式策略。
 *   2. 通道名（channel）是全系统统一标识，3.2-3.5 各接入方必须按下方约定命名，
 *      保证 fallback_events 表可跨层聚合统计。
 *
 * 8 层清单（对齐 spec.md Wave 4 兜底矩阵表）与接入点约定：
 *   PUBLISH_CHANNEL  发布通道    oauth_api → cookie_bridge → python_spawn → republish_queue   （Task 3.2 接入）
 *   PYTHON_BRIDGE    Python 桥接 http_api → spawn → health_probe_switch → queue_buffer         （Task 3.2 接入）
 *   AI_PROVIDER      AI 供应商   primary_key → backup_key → cross_provider → explicit_failure （Task 3.3 接入）
 *   ACCOUNT_MATRIX   账号矩阵    account_primary → group_healthy_substitute → proxy_pool → cooldown_reassign （Task 3.4 接入）
 *   EXECUTION_STATE  执行态      memory → postgres_persistent → redis_cache → restart_recovery_scan （Task 3.5 接入）
 *   DATA_COLLECTION  数据采集    platform_api → cookie_pool_crawl → resampled_retry → marked_unavailable （Task 3.2/3.4 接入）
 *   REDIS            Redis       primary_connection → pool_retry → readonly_degraded → fail_closed_503 （Task 3.2 接入）
 *   FRONTEND         前端        primary_api → idempotent_retry → skeleton_partial → explicit_error_state （前端侧配合）
 *
 * 信息时效：截至 2026-08-14
 */

/**
 * 兜底矩阵层枚举（8 层）。
 */
export enum FallbackLayer {
  PUBLISH_CHANNEL = 'PUBLISH_CHANNEL',
  PYTHON_BRIDGE = 'PYTHON_BRIDGE',
  AI_PROVIDER = 'AI_PROVIDER',
  ACCOUNT_MATRIX = 'ACCOUNT_MATRIX',
  EXECUTION_STATE = 'EXECUTION_STATE',
  DATA_COLLECTION = 'DATA_COLLECTION',
  REDIS = 'REDIS',
  FRONTEND = 'FRONTEND',
}

/**
 * 降级链单步定义。
 */
export interface FallbackStepDefinition {
  /** 通道名（全系统统一标识，见文件头约定；如 'oauth_api' / 'cookie_bridge'） */
  channel: string;
  /** 执行器标识（执行本通道的服务名/Bean 名，供 3.2-3.5 接入时定位，如 'CookieBridgePublishService'） */
  executor: string;
  /** 降级条件的人类可读描述（何时从上一步降级到本步），用于审计与前端展示 */
  degradeCondition: string;
}

/**
 * 层级策略参数（触发阈值 / 冷却 / 重试 / 半开探测）。
 *
 * 语义：
 *   - failureThreshold：主链路连续失败达到该次数后进入 OPEN（冷却期），后续调用直接走兜底链
 *   - cooldownSeconds：OPEN 状态冷却时长，期间不尝试主链路
 *   - maxRetries：单个通道内的失败重试上限（含首次共执行 maxRetries + 1 次）
 *   - halfOpenProbeSeconds：半开态下两次主链路探测的最小间隔，防止高频请求反复冲击半开探测
 */
export interface FallbackPolicyParams {
  failureThreshold: number;
  cooldownSeconds: number;
  maxRetries: number;
  halfOpenProbeSeconds: number;
}

/**
 * 一个层的完整兜底策略（声明式）。
 */
export interface FallbackLayerStrategy {
  layer: FallbackLayer;
  /** 主链路步骤定义 */
  primary: FallbackStepDefinition;
  /** 兜底链（按优先级排序，索引 0 优先级最高） */
  fallbacks: FallbackStepDefinition[];
  /** 策略参数 */
  policy: FallbackPolicyParams;
}

/**
 * 层运行时状态快照（只读，供监控与 3.2-3.5 接入方判断链路形态）。
 */
export type FallbackLayerRuntimeState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface FallbackLayerSnapshot {
  layer: FallbackLayer;
  state: FallbackLayerRuntimeState;
  consecutiveFailures: number;
  /** 当前实际服务的通道（CLOSED 态为主链路通道；OPEN/HALF_OPEN 态为兜底通道） */
  activeChannel: string;
  /** 进入当前 OPEN 周期的时间戳（epoch ms，未 OPEN 为 null） */
  openedAt: number | null;
}

/**
 * 执行上下文（事件关联字段）。
 */
export interface FallbackExecutionContext {
  /** 关联资源 ID（如发布任务 ID / 账号 ID），落 fallback_events.resource_id */
  resourceId?: string;
  /** 链路追踪 ID，落 fallback_events.trace_id */
  traceId?: string;
}
