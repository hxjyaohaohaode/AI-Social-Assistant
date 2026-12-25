/**
 * ACCOUNT_MATRIX 层兜底类型与常量（deep-harden-fallback-matrix Task 3.4）
 *
 * 通道链（对齐 fallback-strategy.types.ts 头部约定）：
 *   account_primary → group_healthy_substitute → proxy_pool → cooldown_reassign
 *
 * 设计意图：
 *   1. 账号失败类别驱动冷却时长（Redis TTL，参考 Task 3.3 ai-key:cooldown 模式）：
 *      封禁/禁用类长冷却、限流类短冷却、凭证失效类中冷却——冷却期内该账号
 *      不再被选为替代候选，TTL 过期自动恢复可选（无需显式清除）。
 *   2. IP 风控类错误（发布返回风控/封禁字样）触发 proxy_pool 通道切换代理重试。
 *   3. PlatformAccountEntity 无独立权重字段，替代账号排序口径 = healthScore DESC +
 *      lastSyncAt DESC（最近同步时间近似“最近可用时间”），在任务报告中说明。
 *
 * 信息时效：截至 2026-08-14
 */
import type { PlatformAccountEntity } from '../entities/platform-account.entity';
import type { FallbackOutcome } from '../../../common/fallback/fallback-matrix.service';

/** 账号失败类别（驱动冷却 TTL 与通道决策） */
export type AccountFailureCategory =
  | 'cookie_invalid'
  | 'token_expired'
  | 'rate_limited'
  | 'banned'
  | 'disabled'
  | 'risk_control'
  | 'publish_failed';

/** Redis 冷却键前缀（值=失败类别，TTL=类别冷却时长） */
export const ACCOUNT_COOLDOWN_PREFIX = 'account:cooldown:';

/** 类别 → 冷却秒数（对齐 Task 3.3 CATEGORY_COOLDOWN_SECONDS 常量表模式，非配置项防散落） */
export const ACCOUNT_CATEGORY_COOLDOWN_SECONDS: Readonly<Record<string, number>> = {
  banned: 1800,
  disabled: 1800,
  risk_control: 1200,
  cookie_invalid: 900,
  token_expired: 900,
  rate_limited: 600,
  publish_failed: 0, // 普通发布失败不打冷却（防瞬时网络误杀账号）
};

/** IP 风控/封禁类错误判定（平台返回错误文本匹配，大小写不敏感） */
export const RISK_CONTROL_ERROR_PATTERN =
  /(风控|封禁|禁言|账号异常|banned|blocked|risk[_-]?control|forbidden|access_denied)/i;

/** 发布失败但未命中风控 → 通道间传递的默认类别 */
export const DEFAULT_PUBLISH_FAILURE_CATEGORY: AccountFailureCategory = 'publish_failed';

/** 单账号健康评估结果（纯本地判定，不调用平台 API，避免健康检查本身触发风控） */
export interface AccountHealthAssessment {
  healthy: boolean;
  category: AccountFailureCategory | null;
  reason: string;
}

/** 账号矩阵执行入参（processor 传入，publish 执行器由调用方注入以保持泛型解耦） */
export interface AccountMatrixExecutionParams {
  /** 发布记录 ID（事件 resourceId） */
  recordId: string;
  platform: string;
  /** 任务绑定的原账号 ID */
  accountId: string;
  userId: string;
}

/** 通道成功承载值：内层发布链结果 + 最终使用账号 */
export interface AccountMatrixValue<T> {
  /** 内层发布执行结果（PUBLISH_CHANNEL 兜底链 outcome 或 Cookie 主轨包装） */
  inner: FallbackOutcome<T>;
  /** 最终实际发布使用的账号概要 */
  account: { id: string; displayName: string; platform: string; reassigned: boolean };
}

/** executePublishWithAccountFallback 结构化返回 */
export interface AccountMatrixOutcome<T> {
  outcome: FallbackOutcome<AccountMatrixValue<T>>;
  /** 全组不健康 → 任务挂起（调用方应置 pending + 原因，禁止假成功） */
  suspended: boolean;
  suspendReason: string | null;
}

/** 通道执行内部错误（携带失败类别供下游通道决策） */
export class AccountChannelError extends Error {
  readonly category: AccountFailureCategory;

  constructor(message: string, category: AccountFailureCategory) {
    super(message);
    this.name = 'AccountChannelError';
    this.category = category;
  }
}

/** 全组不健康挂起错误（cooldown_reassign 通道末态） */
export class AccountSuspendedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AccountSuspendedError';
  }
}

/** 替代候选筛选口径（复用 AccountAssignmentService 的健康分阈值语义） */
export const DEFAULT_MIN_HEALTH_SCORE = 60;

/** 账号展示名（与 AccountHealthService.resolveDisplayName 口径一致） */
export function resolveAccountDisplayName(account: PlatformAccountEntity): string {
  return account.displayName || account.platformUsername || account.platformUserId || account.id;
}