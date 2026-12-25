/**
 * 数据治理体系类型定义（V4 P10 Task 57）。
 *
 * 与后端实体保持一致：
 * - backend/src/modules/data-platform/entities/governance-policy.entity.ts
 *
 * 信息时效：截至 2026-07-17
 */

/** 治理策略类型 */
export type GovernancePolicyType =
    | 'data_quality'
    | 'data_security'
    | 'data_privacy'
    | 'data_retention'
    | 'data_access'
    | 'data_classification'
    | 'data_lifecycle';

/** 治理策略状态 */
export type GovernancePolicyStatus = 'draft' | 'active' | 'suspended' | 'archived';

/** 治理指标类型 */
export type GovernanceMetricType =
    | 'maturity'
    | 'coverage'
    | 'compliance'
    | 'audit_pass_rate'
    | 'issue_resolution'
    | 'data_quality';

/** 审计操作类型 */
export type AuditOperationType =
    | 'create'
    | 'update'
    | 'delete'
    | 'publish'
    | 'access'
    | 'export'
    | 'approve'
    | 'reject';

/** 审计结果 */
export type AuditResult = 'success' | 'failure' | 'denied';

/** 治理策略适用范围 */
export interface GovernancePolicyScope {
    assetTypes?: string[];
    departments?: string[];
    assetIds?: string[];
}

/** 治理角色成员 */
export interface GovernanceMember {
    userId: string;
    userName: string;
    joinedAt: string;
}

/** 治理策略 */
export interface GovernancePolicyInfo {
    id: string;
    tenantId: string;
    name: string;
    code: string;
    type: GovernancePolicyType;
    scope: GovernancePolicyScope;
    description: string | null;
    status: GovernancePolicyStatus;
    version: number;
    effectiveAt: string | null;
    expiresAt: string | null;
    content: Record<string, unknown>;
    ownerId: string | null;
    createdAt: string;
    updatedAt: string;
}

/** 治理角色 */
export interface GovernanceRoleInfo {
    id: string;
    tenantId: string;
    name: string;
    description: string | null;
    permissions: string[];
    members: GovernanceMember[];
    isBuiltin: boolean;
    createdAt: string;
    updatedAt: string;
}

/** 治理审计日志 */
export interface GovernanceAuditInfo {
    id: string;
    tenantId: string;
    operation: AuditOperationType;
    operatorId: string;
    operatorName: string | null;
    objectType: string;
    objectId: string | null;
    objectName: string | null;
    result: AuditResult;
    details: Record<string, unknown>;
    ip: string | null;
    operatedAt: string;
}

/** 治理指标 */
export interface GovernanceMetricInfo {
    id: string;
    tenantId: string;
    name: string;
    code: string;
    type: GovernanceMetricType;
    value: number;
    target: number | null;
    unit: string;
    trend: number[];
    recordedAt: string;
    notes: string | null;
    createdAt: string;
    updatedAt: string;
}

/** 治理看板 */
export interface GovernanceDashboard {
    maturity: number;
    policyCoverage: number;
    complianceRate: number;
    auditPassRate: number;
    totalPolicies: number;
    activePolicies: number;
    totalAudits: number;
}

/** 创建策略请求 */
export interface CreatePolicyRequest {
    name: string;
    code: string;
    type: GovernancePolicyType;
    scope?: GovernancePolicyScope;
    description?: string;
    status?: GovernancePolicyStatus;
    effectiveAt?: string;
    expiresAt?: string;
    content?: Record<string, unknown>;
    ownerId?: string;
}

/** 更新策略请求 */
export interface UpdatePolicyRequest {
    name?: string;
    scope?: GovernancePolicyScope;
    description?: string;
    status?: GovernancePolicyStatus;
    effectiveAt?: string;
    expiresAt?: string;
    content?: Record<string, unknown>;
    ownerId?: string;
}

/** 查询策略参数 */
export interface QueryPoliciesParams {
    keyword?: string;
    type?: GovernancePolicyType;
    status?: GovernancePolicyStatus;
    page?: number;
    limit?: number;
}

/** 策略列表响应 */
export interface PolicyListResponse {
    items: GovernancePolicyInfo[];
    total: number;
}

/** 角色成员输入 */
export interface GovernanceMemberInput {
    userId: string;
    userName: string;
}

/** 创建治理角色请求 */
export interface CreateGovernanceRoleRequest {
    name: string;
    description?: string;
    permissions?: string[];
    members?: GovernanceMemberInput[];
}

/** 更新治理角色请求 */
export interface UpdateGovernanceRoleRequest {
    name?: string;
    description?: string;
    permissions?: string[];
    members?: GovernanceMemberInput[];
}

/** 添加角色成员请求 */
export interface AddRoleMemberRequest {
    userId: string;
    userName: string;
}

/** 创建审计记录请求 */
export interface CreateAuditRequest {
    operation: AuditOperationType;
    operatorId: string;
    operatorName?: string;
    objectType: string;
    objectId?: string;
    objectName?: string;
    result: AuditResult;
    details?: Record<string, unknown>;
    ip?: string;
}

/** 查询审计日志参数 */
export interface QueryAuditsParams {
    operatorId?: string;
    operation?: string;
    objectType?: string;
    result?: AuditResult;
    startDate?: string;
    endDate?: string;
    page?: number;
    limit?: number;
}

/** 审计日志列表响应 */
export interface AuditListResponse {
    items: GovernanceAuditInfo[];
    total: number;
}

/** 创建治理指标请求 */
export interface CreateMetricRequest {
    name: string;
    code: string;
    type: GovernanceMetricType;
    value: number;
    target?: number;
    unit?: string;
    trend?: number[];
    notes?: string;
}
