/**
 * 多租户与计费体系前端类型定义。
 *
 * 与后端 tenant 模块实体保持一致。
 * 后端来源：
 * - backend/src/modules/tenant/entities/tenant.entity.ts
 * - backend/src/modules/tenant/entities/tenant-quota.entity.ts
 * - backend/src/modules/tenant/entities/plan.entity.ts
 * - backend/src/modules/tenant/entities/subscription.entity.ts
 * - backend/src/modules/tenant/entities/billing-record.entity.ts
 * - backend/src/modules/tenant/entities/usage-metric.entity.ts
 */

/** 租户状态 */
export type TenantStatus = 'active' | 'frozen' | 'cancelled';

/** 租户套餐编码 */
export type TenantPlanCode = 'free' | 'basic' | 'pro' | 'enterprise';

/** 配额维度 */
export type QuotaDimension =
  | 'max_users'
  | 'max_contents'
  | 'max_api_calls'
  | 'max_storage_bytes';

/** 套餐计费周期 */
export type BillingCycle = 'monthly' | 'yearly';

/** 订阅状态 */
export type SubscriptionStatus =
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'cancelled'
  | 'expired';

/** 账单状态 */
export type BillingStatus =
  | 'pending'
  | 'paid'
  | 'failed'
  | 'refunded'
  | 'voided';

/** 账单明细项类型 */
export type BillingItemType =
  | 'subscription'
  | 'overage'
  | 'addon'
  | 'refund'
  | 'adjustment';

/**
 * 租户信息。
 */
export interface TenantInfo {
  id: string;
  name: string;
  code: string;
  contactEmail: string | null;
  contactPhone: string | null;
  status: TenantStatus;
  planCode: TenantPlanCode;
  planStartedAt: string | null;
  planExpiresAt: string | null;
  isDefault: boolean;
  frozenReason: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * 租户配额。
 */
export interface TenantQuota {
  id: string;
  tenantId: string;
  dimension: QuotaDimension;
  limitValue: number;
  usedValue: number;
  temporaryLimit: number | null;
  temporaryExpiresAt: string | null;
  resetPeriod: 'monthly' | 'daily' | 'none';
  lastResetAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * 套餐信息。
 */
export interface PlanInfo {
  id: string;
  code: TenantPlanCode;
  name: string;
  description: string | null;
  priceMonthly: number;
  priceYearly: number;
  features: Record<string, boolean>;
  quotas: Record<string, number>;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * 订阅信息。
 */
export interface SubscriptionInfo {
  id: string;
  tenantId: string;
  planCode: TenantPlanCode;
  billingCycle: BillingCycle;
  status: SubscriptionStatus;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  cancelledAt: string | null;
  trialEndAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * 账单明细项。
 */
export interface BillingItem {
  type: BillingItemType;
  description: string;
  amount: number;
  quantity: number;
}

/**
 * 账单记录。
 */
export interface BillingRecord {
  id: string;
  tenantId: string;
  invoiceNumber: string;
  planCode: TenantPlanCode;
  status: BillingStatus;
  periodStart: string;
  periodEnd: string;
  items: BillingItem[];
  amount: number;
  paidAmount: number;
  paymentProvider: string | null;
  paidAt: string | null;
  invoiceId: string | null;
  remark: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * 用量统计项。
 */
export interface UsageSummaryItem {
  dimension: QuotaDimension;
  limitValue: number;
  usedValue: number;
  usagePercent: number;
}

/**
 * 租户列表查询参数。
 */
export interface TenantListParams {
  keyword?: string;
  status?: TenantStatus;
  page?: number;
  limit?: number;
}

/**
 * 租户列表响应。
 */
export interface TenantListResponse {
  items: TenantInfo[];
  total: number;
}

/**
 * 账单列表响应。
 */
export interface BillingListResponse {
  items: BillingRecord[];
  total: number;
}

/**
 * 配额维度中文标签映射。
 */
export const QUOTA_DIMENSION_LABELS: Record<QuotaDimension, string> = {
  max_users: '账号数',
  max_contents: '内容数',
  max_api_calls: 'API调用数（月）',
  max_storage_bytes: '存储容量（字节）',
};

/**
 * 租户状态标签映射。
 */
export const TENANT_STATUS_LABELS: Record<TenantStatus, string> = {
  active: '正常',
  frozen: '已冻结',
  cancelled: '已注销',
};

/**
 * 套餐编码标签映射。
 */
export const PLAN_CODE_LABELS: Record<TenantPlanCode, string> = {
  free: '免费版',
  basic: '基础版',
  pro: '专业版',
  enterprise: '企业版',
};

/**
 * 订阅状态标签映射。
 */
export const SUBSCRIPTION_STATUS_LABELS: Record<SubscriptionStatus, string> = {
  trialing: '试用中',
  active: '已生效',
  past_due: '逾期未付',
  cancelled: '已取消',
  expired: '已到期',
};

/**
 * 账单状态标签映射。
 */
export const BILLING_STATUS_LABELS: Record<BillingStatus, string> = {
  pending: '待支付',
  paid: '已支付',
  failed: '支付失败',
  refunded: '已退款',
  voided: '已作废',
};

/**
 * 金额格式化（人民币分 → 元）。
 */
export function formatAmount(cents: number): string {
  return `¥${(cents / 100).toFixed(2)}`;
}

/**
 * 字节格式化。
 */
export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}
