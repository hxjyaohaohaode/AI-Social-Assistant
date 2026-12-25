/**
 * 财务报表中心前端类型定义。
 *
 * 与后端 finance 模块实体保持一致。
 * 后端来源：
 * - backend/src/modules/finance/entities/finance-period.entity.ts
 * - backend/src/modules/finance/entities/finance-entry.entity.ts
 * - backend/src/modules/finance/entities/finance-report.entity.ts
 */

/** 期间类型 */
export type FinancePeriodType = 'monthly' | 'quarterly' | 'yearly' | 'custom';

/** 期间状态 */
export type FinancePeriodStatus = 'open' | 'closed' | 'locked';

/** 条目类型 */
export type FinanceEntryType =
    | 'revenue'
    | 'expense'
    | 'asset'
    | 'liability'
    | 'equity';

/** 报表类型 */
export type FinanceReportType =
    | 'income_statement'
    | 'cash_flow'
    | 'balance_sheet'
    | 'summary';

/** 报表状态 */
export type FinanceReportStatus =
    | 'draft'
    | 'published'
    | 'archived';

/** 财务期间 */
export interface FinancePeriod {
    id: string;
    tenantId: string;
    periodName: string;
    periodType: FinancePeriodType;
    startDate: string;
    endDate: string;
    status: FinancePeriodStatus;
    closedAt: string | null;
    closedBy: string | null;
    remark: string | null;
    createdAt: string;
    updatedAt: string;
}

/** 财务条目 */
export interface FinanceEntry {
    id: string;
    tenantId: string;
    periodId: string;
    entryType: FinanceEntryType;
    category: string;
    amount: number;
    entryDate: string;
    description: string;
    dimensions: Record<string, string>;
    createdBy: string;
    createdByName: string;
    createdAt: string;
    updatedAt: string;
}

/** 财务报表 */
export interface FinanceReport {
    id: string;
    tenantId: string;
    periodId: string;
    reportType: FinanceReportType;
    reportName: string;
    summaryData: Record<string, number>;
    budgetData: Record<string, number> | null;
    status: FinanceReportStatus;
    generatedAt: string;
    generatedBy: string;
    exportedAt: string | null;
    exportUrl: string | null;
    createdAt: string;
    updatedAt: string;
}

/** 维度分析结果 */
export interface DimensionAnalysisResult {
    dimension: string;
    items: Array<{ value: string; amount: number; count: number }>;
    totalAmount: number;
}

/** 期间对比结果 */
export interface ComparisonResult {
    current: { periodName: string; amount: number };
    previous: { periodName: string; amount: number };
    budget: { amount: number } | null;
    yearOnYear: number;
    monthOnMonth: number;
    budgetVariance: number | null;
}

/** 期间类型标签映射 */
export const PERIOD_TYPE_LABELS: Record<FinancePeriodType, string> = {
    monthly: '月度',
    quarterly: '季度',
    yearly: '年度',
    custom: '自定义',
};

/** 期间状态标签映射 */
export const PERIOD_STATUS_LABELS: Record<FinancePeriodStatus, string> = {
    open: '开放中',
    closed: '已关闭',
    locked: '已锁定',
};

/** 条目类型标签映射 */
export const ENTRY_TYPE_LABELS: Record<FinanceEntryType, string> = {
    revenue: '收入',
    expense: '支出',
    asset: '资产',
    liability: '负债',
    equity: '权益',
};

/** 报表类型标签映射 */
export const REPORT_TYPE_LABELS: Record<FinanceReportType, string> = {
    income_statement: '利润表',
    cash_flow: '现金流量表',
    balance_sheet: '资产负债表',
    summary: '汇总报表',
};

/** 报表状态标签映射 */
export const REPORT_STATUS_LABELS: Record<FinanceReportStatus, string> = {
    draft: '草稿',
    published: '已发布',
    archived: '已归档',
};
