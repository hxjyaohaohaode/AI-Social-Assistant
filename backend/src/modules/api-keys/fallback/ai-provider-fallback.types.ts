/**
 * AI 供应商兜底链类型与声明式配置（deep-harden-fallback-matrix Wave 4 / Task 3.3）
 *
 * 设计意图：
 *   1. 跨供应商降级映射必须按"模型能力"声明（chat/image/video），能力不匹配时
 *      明确失败（错误信息说明"无具备该能力的可用供应商"），禁止静默换模型。
 *   2. Key 失败类别（auth_failed/rate_limited 等）是事件与日志中唯一允许出现的
 *      失败语义——任何 Key 明文/密文不得进入日志、事件与响应。
 *
 * 与 FallbackMatrixService 的通道映射（对齐 fallback-strategy.types.ts 头注释）：
 *   AI_PROVIDER  primary_key → backup_key → cross_provider → explicit_failure
 *     primary_key      = 主供应商（能力链 primary）经冷却过滤后的首选 Key
 *     backup_key       = 主供应商其余活跃 Key 依序轮换
 *     cross_provider   = 能力链 fallbacks 中已接入执行器的降级供应商（含其 Key 轮换）
 *     explicit_failure = 全链失败的明确失败态（错误信息含"无具备该能力的可用供应商"语义）
 *
 * 信息时效：截至 2026-08-14
 */

/** 模型能力维度（降级链按能力声明，跨能力不互相兜底） */
export type AiCapability = 'chat' | 'image' | 'video';

/**
 * Key/供应商调用失败类别。
 * 仅 auth_failed 与 rate_limited 触发 Key 冷却标记（401/403 Key 大概率失效冷却长；
 * 429 限流冷却短；5xx/网络错误是供应商侧问题，不标记 Key 避免误杀健康 Key）。
 */
export type AiKeyFailureCategory =
  | 'auth_failed'
  | 'rate_limited'
  | 'provider_error'
  | 'network_error';

/** 触发 Key 冷却标记的类别 */
export const COOLDOWN_CATEGORIES: readonly AiKeyFailureCategory[] = [
  'auth_failed',
  'rate_limited',
];

/** 各失败类别的冷却时长（秒）：Key 无效不会自愈但管理员可能修复，取有限时长 */
export const CATEGORY_COOLDOWN_SECONDS: Readonly<Record<string, number>> = {
  auth_failed: 1800,
  rate_limited: 60,
};

/**
 * 能力降级链注册表（单一事实源，按模型能力声明）。
 *
 * 映射依据（getProviders 供应商能力 + spec Wave 4 表格"DeepSeek↔Coze↔可灵"按能力拆解）：
 *   chat  : deepseek 主 → coze 备（coze chat 执行器未接入前，cross_provider 通道明确失败）
 *   image : jimeng  主 → tongyi 备（通义万相，getProviders 声明为"图片生成（备用）"）
 *   video : kling   主 → 无备选（可灵为唯一视频供应商，全失败时明确失败态）
 */
export const AI_PROVIDER_CAPABILITY_CHAINS: Readonly<
  Record<AiCapability, { primary: string; fallbacks: string[] }>
> = {
  chat: { primary: 'deepseek', fallbacks: ['coze'] },
  image: { primary: 'jimeng', fallbacks: ['tongyi'] },
  video: { primary: 'kling', fallbacks: [] },
};

/** 数据库无活跃 Key 时的环境变量回退（保持旧行为：env Key 不落库不可轮换用量） */
export const PROVIDER_ENV_FALLBACK: Readonly<
  Record<string, { keyVar: string; secretVar?: string }>
> = {
  deepseek: { keyVar: 'DEEPSEEK_API_KEY' },
  coze: { keyVar: 'COZE_API_KEY' },
  jimeng: { keyVar: 'JIMENG_ACCESS_KEY', secretVar: 'JIMENG_SECRET_KEY' },
  tongyi: { keyVar: 'TONGYI_API_KEY' },
  kling: { keyVar: 'KLING_ACCESS_KEY', secretVar: 'KLING_SECRET_KEY' },
};

/** Redis 键前缀：Key 冷却标记（值 = 失败类别，TTL = 类别冷却时长） */
export const KEY_COOLDOWN_PREFIX = 'ai-key:cooldown:';

/** Redis 键前缀：生成类请求幂等标记（SETNX 短窗口防重复提交/重复计费） */
export const IDEMPOTENCY_PREFIX = 'ai-fallback:idem:';

/** env 回退 Key 的虚拟 keyId（冷却标记同样适用） */
export function envKeyId(provider: string): string {
  return `env:${provider}`;
}

/**
 * AI 供应商调用错误（轮换判定与事件语义的载体）。
 *
 * 安全约束：message 仅含 provider/类别/状态码，严禁携带 Key 明文、密文或供应商
 * 原始响应体（可能含敏感信息）——该 message 会进入 fallback_events.reason 与日志。
 */
export class AiProviderCallError extends Error {
  readonly provider: string;
  readonly category: AiKeyFailureCategory;
  readonly statusCode?: number;

  constructor(provider: string, category: AiKeyFailureCategory, statusCode?: number) {
    super(
      `[ai-provider] provider=${provider} category=${category}` +
        (statusCode !== undefined ? ` status=${statusCode}` : ''),
    );
    this.name = 'AiProviderCallError';
    this.provider = provider;
    this.category = category;
    this.statusCode = statusCode;
  }
}

/** 传给供应商执行器的 Key 上下文（明文仅在服务端内存瞬时解密使用） */
export interface AiKeyContext {
  /** Key 标识（DB 主键或 env 虚拟 ID，用于冷却标记与用量统计；非 Key 明文） */
  keyId: string;
  apiKey: string;
  apiSecret?: string;
}

/** 各供应商执行器映射（provider → 以指定 Key 调用该供应商） */
export type AiProviderExecutorMap<T> = Partial<
  Record<string, (ctx: AiKeyContext) => Promise<T>>
>;

/** 兜底执行请求 */
export interface AiProviderExecutionRequest<T> {
  capability: AiCapability;
  /** 发起调用的用户（事件 resourceId 关联） */
  userId: string;
  /** 客户端幂等键：仅生成类（image/video）启用 SETNX 去重，未提供则跳过 */
  requestId?: string;
  /** 链路追踪 ID（透传 fallback_events.trace_id） */
  traceId?: string;
  executors: AiProviderExecutorMap<T>;
}
