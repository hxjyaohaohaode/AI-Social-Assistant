/**
 * 运行时响应 schema 守卫（Task 2.3 / M-03）
 *
 * 设计意图：
 *   1. 为 12 个原崩溃路由消费的高风险接口响应建立 Zod 运行时校验——
 *      schema 以「真实后端契约」为准（types/* 与后端 DTO 对齐），而非 mock 结构；
 *      08-10 报告证实部分 mock 包裹结构是假阳性，但 `.map()/.length/.find()`
 *      对未验证值的崩溃风险真实存在（部分数据/降级响应/partial 场景）
 *   2. 校验失败 → 稳定 fallback（空数组/空对象/null）+ console.warn，
 *      绝不让异常冒泡到 ErrorBoundary；页面呈现既有 EmptyState 空态
 *   3. safeDateText 统一日期格式化：无效值渲染「日期无效」而非 Invalid Date
 *
 * zod 版本：4.4.3（npm registry 2026-08-14 实查稳定版）
 * 信息时效：截至 2026-08-14
 */
import { z } from 'zod';

/* ── 通用工具 ── */

/** schema 校验失败时返回 fallback，成功返回解析值（strip 未知键） */
export function parseOr<T>(schema: z.ZodType<T>, value: unknown, fallback: T, context = 'api'): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    const firstIssue = result.error?.issues?.[0];
    console.warn(
      `[SchemaGuard] ${context} 响应数据格式异常，已降级为兜底值`,
      firstIssue ? `${firstIssue.path.join('.')}: ${firstIssue.message}` : '',
    );
    return fallback;
  }
  return result.data;
}

/** 任意值安全取数组（Array.isArray 收窄，null/undefined/对象 → []） */
export function safeArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

/** 安全日期格式化：空值 '-'，无效日期「日期无效」，正常 zh-CN 本地化 */
export function safeDateText(value: unknown): string {
  if (value === null || value === undefined || value === '') return '-';
  const date = new Date(value as string | number);
  if (Number.isNaN(date.getTime())) return '日期无效';
  return date.toLocaleString('zh-CN');
}

/** 任意值安全取 Record（Object.keys/entries 前置守卫） */
export function safeRecord(value: unknown): Record<string, number> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, number>)
    : {};
}

/* ── 容器级守卫（保留原始对象/元素引用，不 strip 业务字段） ──
 * 适用于元素字段开放的业务列表与详情对象：仅确认「容器形状」（数组/分页结构/含 id），
 * 原样返回引用，元素内字段由消费点 `??`/safeArray 兜底。
 * 与严格 schema（下方 strip 模式）互补：严格 schema 仅用于页面消费字段封闭的场景。
 */
export function parseListLike<T>(raw: unknown, context: string): T[] {
  if (Array.isArray(raw)) return raw as T[];
  console.warn(`[SchemaGuard] ${context} 期望数组，实际 ${typeof raw}，降级 []`);
  return [];
}

export function parsePageItems<T>(raw: unknown, context: string): { items: T[]; total: number } {
  const obj = (raw ?? {}) as { items?: unknown; total?: unknown };
  const items = Array.isArray(obj.items) ? (obj.items as T[]) : [];
  const total = typeof obj.total === 'number' ? obj.total : 0;
  if (!Array.isArray(obj.items) || typeof obj.total !== 'number') {
    console.warn(`[SchemaGuard] ${context} 分页结构异常，已降级 { items, total: 0 }`);
  }
  return { items, total };
}

/** 详情对象守卫：仅确认含 id（存在性），通过则原样返回（不 strip 字段） */
export function parseDetailLike<T extends { id: string }>(raw: unknown, context: string): T | null {
  if (raw && typeof raw === 'object' && typeof (raw as { id?: unknown }).id === 'string') {
    return raw as T;
  }
  console.warn(`[SchemaGuard] ${context} 详情结构异常（缺 id），降级 null`);
  return null;
}
/* ── 数据看板 / 报表（dashboard 模块契约：types/dashboard.ts） ── */

export const trendDataSchema = z.object({
  dates: z.array(z.string()),
  publishCounts: z.array(z.number()),
  engagementRates: z.array(z.number()),
});

export const rankingItemsSchema = z.array(
  z.object({
    rank: z.number(),
    contentId: z.string(),
    title: z.string(),
    platform: z.string(),
    contentType: z.string().catch(''),
    publishedAt: z.string().catch(''),
    views: z.number(),
    likes: z.number(),
    comments: z.number(),
    shares: z.number(),
    engagementRate: z.number(),
  }),
);

export const platformDistributionSchema = z.array(
  z.object({ platform: z.string(), count: z.number() }),
);

export const dashboardOverviewSchema = z.object({
  totalContents: z.number(),
  publishedContents: z.number().catch(0),
  failedRecords: z.number().catch(0),
  totalAccounts: z.number(),
  totalPublishRecords: z.number(),
  publishedRecords: z.number(),
  avgEngagementRate: z.number(),
  activeAccounts: z.number(),
});

export const aiInsightsSchema = z.array(
  z.object({
    id: z.string().optional(),
    type: z.enum(['opportunity', 'warning', 'suggestion']),
    title: z.string(),
    content: z.string(),
  }),
);

/* ── RBAC（auth/roles 模块契约：types/rbac.ts） ── */

const permissionDefaults = { permissions: z.array(z.string()).catch([]) };

export const rolesSchema = z.array(
  z
    .object({
      id: z.string(),
      name: z.string(),
      code: z.string(),
      description: z.string().catch(''),
      createdAt: z.string().catch(''),
    })
    .extend(permissionDefaults),
);

export const roleDetailSchema = z.object({
  id: z.string(),
  name: z.string().catch(''),
  code: z.string().catch(''),
  description: z.string().catch(''),
  createdAt: z.string().catch(''),
  permissions: z.array(z.string()).catch([]),
});

export const permissionItemsSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      code: z.string(),
      name: z.string(),
      module: z.string(),
      type: z.enum(['menu', 'data', 'operation']),
      description: z.string().catch(''),
      createdAt: z.string().catch(''),
    }),
  ),
});

const userBriefSchema = z.object({
  id: z.string(),
  username: z.string().catch(''),
  email: z.string().catch(''),
  displayName: z.string().catch(''),
  isActive: z.boolean().catch(true),
  roles: z.array(z.string()).catch([]),
});

export const userPageSchema = z.object({
  items: z.array(userBriefSchema),
  total: z.number().catch(0),
});

export const userItemsSchema = z.object({ items: z.array(userBriefSchema) });

/* ── 线索 / 客户（lead-engine + customer-followup 契约：types/leads.ts、types/customer-followup.ts） ── */

const leadStatisticsSchema = z.object({
  total: z.number().catch(0),
  byStatus: z
    .array(z.object({ status: z.string(), count: z.number() }))
    .catch([]),
  byAssignee: z
    .array(z.object({ assignee: z.string().optional(), count: z.number() }))
    .catch([]),
});

export { leadStatisticsSchema };

export const leadDetailSchema = z.object({
  id: z.string(),
  platform: z.string(),
  status: z.string(),
  score: z.number().catch(0),
  content: z.string().catch(''),
  createdAt: z.string().catch(''),
  assignedTo: z.string().nullish().catch(null),
});

export const customerSchema = z.object({
  id: z.string(),
  name: z.string().catch(''),
});

export const communicationItemsSchema = z.object({
  items: z.array(z.object({ id: z.string() })),
});

/* ── 智能素材库（smart-asset-library 契约） ── */

export const clustersSchema = z.array(
  z.object({
    id: z.string(),
    clusterName: z.string().catch(''),
  }),
);

export const assetItemsSchema = z.object({
  items: z.array(z.object({ id: z.string() })),
});

/* ── Cookie 桥接层指标（cookie-bridge 模块契约） ──
 * metrics.cookies.byStatus 等嵌套 Record 被 Object.keys/entries 直接消费，
 * 缺字段即崩溃。ensureCookieBridgeMetrics 采用「保留原对象 + 补齐关键结构」策略，
 * 避免整体替换丢失页面消费的其他字段。
 */
export function ensureCookieBridgeMetrics<T>(raw: T | null | undefined): T {
  const obj = (raw ?? {}) as Record<string, unknown>;
  const cookies = (obj.cookies ?? {}) as Record<string, unknown>;
  const events = (obj.events ?? {}) as Record<string, unknown>;
  const events24h = (events.last24h ?? {}) as Record<string, unknown>;
  const publish = (obj.publishRecords ?? {}) as Record<string, unknown>;
  const publish24h = (publish.last24h ?? {}) as Record<string, unknown>;
  return {
    ...obj,
    cookies: {
      ...cookies,
      byStatus: safeRecord(cookies.byStatus),
      byPlatform: safeRecord(cookies.byPlatform),
    },
    events: {
      ...events,
      last24h: { ...events24h, bySeverity: safeRecord(events24h.bySeverity) },
    },
    publishRecords: {
      ...publish,
      last24h: { ...publish24h, bySource: safeRecord(publish24h.bySource) },
    },
  } as unknown as T;
}

/** Cookie 校准记录 diffDetails（Object.entries 直接消费）；值类型由调用方以泛型参数声明 */
export function ensureDiffDetails<T>(raw: unknown): Record<string, T> {
  return raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, T>)
    : {};
}
