/**
 * 危机公关类型定义（V4 P4 Task 25）。
 *
 * 与后端实体保持一致：
 * - backend/src/modules/crisis-pr/entities/*.entity.ts
 *
 * 信息时效：截至 2026-07-15
 */

import type { AlertSeverity } from './alert';

/** 危机类型 */
export type CrisisType =
    | 'product_quality'
    | 'service_complaint'
    | 'pr_negative'
    | 'executive_scandal'
    | 'data_breach'
    | 'legal_compliance'
    | 'safety_incident'
    | 'other';

/** 预案状态 */
export type PlanStatus = 'draft' | 'active' | 'archived';

/** 响应流程状态 */
export type ResponseStatus =
    | 'alert'
    | 'assessing'
    | 'plan_activated'
    | 'executing'
    | 'reviewing'
    | 'closed';

/** 媒体模板类型 */
export type TemplateType =
    | 'statement'
    | 'interview'
    | 'press_release'
    | 'qa'
    | 'social_post'
    | 'internal_memo';

/** 发言人话术类型 */
export type ScriptType =
    | 'core_message'
    | 'bridge'
    | 'risk_avoidance'
    | 'empathy'
    | 'commitment';

/** 危机触发条件 */
export interface CrisisTriggerCondition {
    alertRuleIds?: string[];
    keywords?: string[];
    minSeverity?: AlertSeverity;
    crisisTypes?: string[];
    minHotness?: number;
}

/** 危机预案清单项 */
export interface CrisisChecklistItem {
    step: number;
    description: string;
    owner?: string;
    sla?: number;
    done: boolean;
}

/** 响应步骤记录 */
export interface ResponseStepRecord {
    step: number;
    action: string;
    owner: string;
    timestamp: string;
    result: string;
}

/** 危机评估 */
export interface CrisisEvaluation {
    responseSpeed: number;
    handlingQuality: number;
    mediaCommunication: number;
    publicSatisfaction: number;
    overall: number;
}

/** 改进措施 */
export interface CrisisImprovement {
    item: string;
    owner: string;
    dueDate: string;
    status: 'pending' | 'in_progress' | 'done';
}

/** 危机预案 */
export interface CrisisPlanInfo {
    id: string;
    tenantId: string;
    name: string;
    type: CrisisType;
    triggerConditions: CrisisTriggerCondition;
    checklist: CrisisChecklistItem[];
    status: PlanStatus;
    severity: AlertSeverity;
    impactScope: string | null;
    expectedOutcome: string | null;
    notes: string | null;
    createdAt: string;
    updatedAt: string;
}

/** 响应流程 */
export interface ResponseStepInfo {
    id: string;
    tenantId: string;
    type: CrisisType;
    alertId: string | null;
    planId: string | null;
    title: string;
    description: string;
    severity: AlertSeverity;
    status: ResponseStatus;
    triggeredAt: string;
    assessedAt: string | null;
    planActivatedAt: string | null;
    executedAt: string | null;
    closedAt: string | null;
    steps: ResponseStepRecord[];
    reviewId: string | null;
    ownerId: string | null;
    createdAt: string;
    updatedAt: string;
    plan?: CrisisPlanInfo | null;
}

/** 媒体模板 */
export interface MediaTemplateInfo {
    id: string;
    tenantId: string;
    name: string;
    type: TemplateType;
    applicableTypes: string[];
    content: string;
    placeholders: Array<{ key: string; description: string }>;
    isActive: boolean;
    notes: string | null;
    createdAt: string;
    updatedAt: string;
}

/** 发言人话术 */
export interface SpokespersonScript {
    id: string;
    type: ScriptType;
    title: string;
    content: string;
    scenario: string;
}

/** 发言人 */
export interface SpokespersonInfo {
    id: string;
    tenantId: string;
    name: string;
    title: string;
    department: string | null;
    phone: string | null;
    email: string | null;
    isPrimary: boolean;
    isActive: boolean;
    expertiseAreas: string[];
    scripts: SpokespersonScript[];
    createdAt: string;
    updatedAt: string;
}

/** 危机复盘 */
export interface CrisisReviewInfo {
    id: string;
    tenantId: string;
    responseId: string;
    title: string;
    crisisSummary: string;
    handlingRecord: string;
    evaluation: CrisisEvaluation;
    lessonsLearned: string;
    improvements: CrisisImprovement[];
    reviewedBy: string;
    reviewedAt: string;
    createdAt: string;
    updatedAt: string;
}

/** 创建危机预案请求 */
export interface CreateCrisisPlanRequest {
    name: string;
    type: CrisisType;
    triggerConditions?: CrisisTriggerCondition;
    checklist?: CrisisChecklistItem[];
    status?: PlanStatus;
    severity?: AlertSeverity;
    impactScope?: string;
    expectedOutcome?: string;
    notes?: string;
}

/** 更新危机预案请求 */
export type UpdateCrisisPlanRequest = Partial<CreateCrisisPlanRequest>;

/** 创建响应流程请求 */
export interface CreateResponseRequest {
    type: CrisisType;
    alertId?: string;
    planId?: string;
    title: string;
    description: string;
    severity: AlertSeverity;
}

/** 更新响应状态请求 */
export interface UpdateResponseStatusRequest {
    status: ResponseStatus;
    ownerId?: string;
}

/** 添加响应步骤请求 */
export interface AddResponseStepRequest {
    action: string;
    owner: string;
    result?: string;
}

/** 创建媒体模板请求 */
export interface CreateMediaTemplateRequest {
    name: string;
    type: TemplateType;
    applicableTypes?: string[];
    content: string;
    placeholders?: Array<{ key: string; description: string }>;
    isActive?: boolean;
    notes?: string;
}

/** 更新媒体模板请求 */
export type UpdateMediaTemplateRequest = Partial<CreateMediaTemplateRequest>;

/** 创建发言人请求 */
export interface CreateSpokespersonRequest {
    name: string;
    title: string;
    department?: string;
    phone?: string;
    email?: string;
    isPrimary?: boolean;
    isActive?: boolean;
    expertiseAreas?: string[];
    scripts?: SpokespersonScript[];
}

/** 更新发言人请求 */
export type UpdateSpokespersonRequest = Partial<CreateSpokespersonRequest>;

/** 创建复盘请求 */
export interface CreateReviewRequest {
    responseId: string;
    title: string;
    crisisSummary: string;
    handlingRecord: string;
    evaluation: CrisisEvaluation;
    lessonsLearned: string;
    improvements?: CrisisImprovement[];
}

/** 响应流程查询参数 */
export interface QueryResponsesParams {
    status?: ResponseStatus;
    type?: CrisisType;
    page?: number;
    limit?: number;
}

/** 响应流程列表响应 */
export interface ResponseListResponse {
    items: ResponseStepInfo[];
    total: number;
}
