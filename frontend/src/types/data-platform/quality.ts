/**
 * 数据质量监控类型定义（V4 P10 Task 55）。
 *
 * 与后端实体保持一致：
 * - backend/src/modules/data-platform/entities/quality-rule.entity.ts
 *
 * 信息时效：截至 2026-07-17
 */

/** 质量规则类型 */
export type QualityRuleType =
    | 'completeness'
    | 'accuracy'
    | 'consistency'
    | 'timeliness'
    | 'uniqueness'
    | 'validity';

/** 质量严重程度 */
export type QualitySeverity = 'info' | 'warning' | 'error' | 'critical';

/** 质量检查状态 */
export type QualityCheckStatus = 'passed' | 'failed' | 'error' | 'skipped';

/** 质量问题状态 */
export type QualityIssueStatus = 'open' | 'in_progress' | 'resolved' | 'closed' | 'ignored';

/** 质量维度评分 */
export interface QualityDimensionScores {
    completeness: number;
    accuracy: number;
    consistency: number;
    timeliness: number;
    uniqueness: number;
    validity: number;
}

/** 质量规则 */
export interface QualityRuleInfo {
    id: string;
    tenantId: string;
    assetId: string;
    ruleName: string;
    type: QualityRuleType;
    description: string | null;
    threshold: number;
    operator: string;
    expression: string | null;
    severity: QualitySeverity;
    isActive: boolean;
    checkFrequency: string;
    metadata: Record<string, unknown>;
    createdAt: string;
    updatedAt: string;
}

/** 质量检查记录 */
export interface QualityCheckInfo {
    id: string;
    tenantId: string;
    ruleId: string;
    assetId: string;
    status: QualityCheckStatus;
    actualValue: number;
    threshold: number;
    passed: boolean;
    durationMs: number | null;
    errorMessage: string | null;
    details: Record<string, unknown>;
    checkedAt: string;
}

/** 质量报告 */
export interface QualityReportInfo {
    id: string;
    tenantId: string;
    assetId: string;
    period: string;
    totalScore: number;
    dimensionScores: QualityDimensionScores;
    passedChecks: number;
    failedChecks: number;
    complianceRate: number;
    summary: string | null;
    generatedAt: string;
}

/** 质量问题 */
export interface QualityIssueInfo {
    id: string;
    tenantId: string;
    assetId: string;
    ruleId: string | null;
    checkId: string | null;
    title: string;
    description: string | null;
    severity: QualitySeverity;
    status: QualityIssueStatus;
    assigneeId: string | null;
    assigneeName: string | null;
    resolutionNote: string | null;
    resolvedAt: string | null;
    createdAt: string;
    updatedAt: string;
}

/** 质量看板 */
export interface QualityDashboard {
    totalScore: number;
    complianceRate: number;
    issueCount: number;
    trend: Array<{ period: string; score: number }>;
}

/** 创建质量规则请求 */
export interface CreateQualityRuleRequest {
    assetId: string;
    ruleName: string;
    type: QualityRuleType;
    description?: string;
    threshold: number;
    operator?: string;
    expression?: string;
    severity?: QualitySeverity;
    isActive?: boolean;
    checkFrequency?: string;
    metadata?: Record<string, unknown>;
}

/** 更新质量规则请求 */
export interface UpdateQualityRuleRequest {
    ruleName?: string;
    description?: string;
    threshold?: number;
    operator?: string;
    expression?: string;
    severity?: QualitySeverity;
    isActive?: boolean;
    checkFrequency?: string;
    metadata?: Record<string, unknown>;
}

/** 查询质量规则参数 */
export interface QueryQualityRulesParams {
    assetId?: string;
    type?: QualityRuleType;
    isActive?: boolean;
}

/** 执行质量检查请求 */
export interface ExecuteCheckRequest {
    ruleId?: string;
    assetId?: string;
}

/** 上报检查结果请求 */
export interface ReportCheckResultRequest {
    ruleId: string;
    assetId: string;
    status: QualityCheckStatus;
    actualValue: number;
    threshold: number;
    passed: boolean;
    durationMs?: number;
    errorMessage?: string;
    details?: Record<string, unknown>;
}

/** 创建质量问题请求 */
export interface CreateQualityIssueRequest {
    assetId: string;
    ruleId?: string;
    checkId?: string;
    title: string;
    description?: string;
    severity: QualitySeverity;
    assigneeId?: string;
    assigneeName?: string;
}

/** 更新质量问题请求 */
export interface UpdateQualityIssueRequest {
    status?: QualityIssueStatus;
    assigneeId?: string;
    assigneeName?: string;
    resolutionNote?: string;
}

/** 查询质量问题参数 */
export interface QueryQualityIssuesParams {
    assetId?: string;
    status?: QualityIssueStatus;
    severity?: QualitySeverity;
    assigneeId?: string;
    page?: number;
    limit?: number;
}

/** 质量问题列表响应 */
export interface QualityIssueListResponse {
    items: QualityIssueInfo[];
    total: number;
}

/** 查询质量报告参数 */
export interface QueryQualityReportsParams {
    assetId?: string;
    period?: string;
}

/** 生成质量报告请求 */
export interface GenerateReportRequest {
    assetId: string;
    period: string;
}
