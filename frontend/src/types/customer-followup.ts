/**
 * 客户跟进模块前端类型定义
 *
 * 设计意图：
 *   1. 与后端 customer-followup 模块的实体/DTO 字段一一对应
 *   2. 提供完整的类型安全，禁止 any
 *
 * 信息时效：截至 2026-07-15
 */

/** 跟进任务状态 */
export type FollowupStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled';

/** 跟进优先级 */
export type FollowupPriority = 'low' | 'medium' | 'high' | 'urgent';

/** 客户阶段 */
export type CustomerStage = 'lead' | 'contacted' | 'interested' | 'converted' | 'churned';

/** 沟通渠道 */
export type CommunicationChannel =
    | 'private_message'
    | 'phone'
    | 'email'
    | 'wechat'
    | 'other';

/** 沟通方向 */
export type CommunicationDirection = 'inbound' | 'outbound';

/** 客户实体 */
export interface Customer {
    id: string;
    leadId: string | null;
    name: string;
    contactInfo: string | null;
    platform: string;
    source: string | null;
    tags: string[];
    stage: CustomerStage;
    createdAt: string;
    updatedAt: string;
}

/** 跟进任务实体 */
export interface FollowupTask {
    id: string;
    leadId: string | null;
    customerId: string | null;
    title: string;
    description: string | null;
    dueDate: string | null;
    priority: FollowupPriority;
    status: FollowupStatus;
    assignedTo: string | null;
    aiScript: string | null;
    actualScript: string | null;
    completedAt: string | null;
    notes: string | null;
    createdAt: string;
    updatedAt: string;
}

/** 沟通记录实体 */
export interface CommunicationRecord {
    id: string;
    customerId: string;
    taskId: string | null;
    channel: CommunicationChannel;
    content: string;
    direction: CommunicationDirection;
    aiGenerated: boolean;
    operatorId: string | null;
    createdAt: string;
}

/** 转化统计 */
export interface FollowupStatistics {
    total: number;
    contacted: number;
    interested: number;
    converted: number;
    churned: number;
    conversionRate: number;
}

/**
 * 任务维度转化漏斗统计
 *
 * 设计意图：
 *   对齐后端 CustomerFollowupService.getFunnelStats 返回结构，
 *   由原 follow-up 模块迁移而来，基于任务 status 字段计算漏斗。
 *
 * 信息时效：截至 2026-07-18
 */
export interface FollowupFunnelStats {
    total: number;
    contacted: number;
    interested: number;
    converted: number;
    lost: number;
    conversionRate: number;
}

/** 创建跟进任务参数 */
export interface CreateFollowupTaskParams {
    leadId?: string;
    customerId?: string;
    title: string;
    description?: string;
    dueDate?: string;
    priority?: FollowupPriority;
    assignedTo?: string;
}

/** 更新跟进任务参数 */
export interface UpdateFollowupTaskParams {
    title?: string;
    description?: string;
    dueDate?: string;
    priority?: FollowupPriority;
    status?: FollowupStatus;
    assignedTo?: string;
    actualScript?: string;
    notes?: string;
}

/** 生成话术参数 */
export interface GenerateScriptParams {
    taskId?: string;
    customerId?: string;
    style?: 'professional' | 'friendly' | 'concise' | 'persuasive';
    channel?: CommunicationChannel;
    context?: string;
}

/** 生成话术返回结果 */
export interface ScriptResult {
    recommended: string;
    alternatives: string[];
    taskId: string | null;
    customerId: string | null;
}

/** 创建客户参数 */
export interface CreateCustomerParams {
    leadId?: string;
    name: string;
    contactInfo?: string;
    platform: string;
    source?: string;
    tags?: string[];
}

/** 添加沟通记录参数 */
export interface AddCommunicationParams {
    taskId?: string;
    channel?: CommunicationChannel;
    content: string;
    direction?: CommunicationDirection;
    aiGenerated?: boolean;
}

/** 转化追踪参数 */
export interface TrackConversionParams {
    stage: 'contacted' | 'interested' | 'converted' | 'churned';
    amount?: string;
    note?: string;
}

/** 任务列表查询参数 */
export interface FollowupTaskListParams {
    customerId?: string;
    leadId?: string;
    status?: FollowupStatus;
    priority?: FollowupPriority;
    assignedTo?: string;
    keyword?: string;
    page?: number;
    pageSize?: number;
    sortField?: 'dueDate' | 'priority' | 'createdAt';
    sortOrder?: 'ASC' | 'DESC';
}

/** 分页结果 */
export interface PaginatedResult<T> {
    items: T[];
    total: number;
}

/** 沟通历史分页结果 */
export interface CommunicationHistoryResult {
    items: CommunicationRecord[];
    total: number;
}
