/**
 * 回收站配置 — 全局默认保留天数与可选值
 *
 * 设计意图：
 *   1. 集中管理回收站保留天数，避免在业务代码硬编码
 *   2. 用户可在设置中修改 retentionDays（仅允许从 options 中选择）
 *   3. 默认 30 天，可选 15/30 天（满足业务需求且避免过长占用存储）
 *
 * 信息时效：截至 2026-07-19
 */

/** 默认保留天数 */
export const DEFAULT_RECYCLE_BIN_RETENTION_DAYS = 30;

/** 可选保留天数列表 */
export const RECYCLE_BIN_RETENTION_OPTIONS: readonly number[] = [15, 30] as const;

/**
 * 校验保留天数是否合法
 * @param days 待校验的天数
 * @returns 合法则返回 true，否则 false
 */
export function isValidRetentionDays(days: number): boolean {
  return RECYCLE_BIN_RETENTION_OPTIONS.includes(days);
}

/**
 * 解析保留天数（不合法时回退到默认值）
 * @param days 待解析的天数
 * @returns 合法的保留天数
 */
export function resolveRetentionDays(days: number | undefined): number {
  if (typeof days === 'number' && isValidRetentionDays(days)) {
    return days;
  }
  return DEFAULT_RECYCLE_BIN_RETENTION_DAYS;
}

/** 回收站配置对象（供 SettingsModule 集成） */
export const RECYCLE_BIN_CONFIG = {
  defaultRetentionDays: DEFAULT_RECYCLE_BIN_RETENTION_DAYS,
  options: RECYCLE_BIN_RETENTION_OPTIONS,
} as const;
