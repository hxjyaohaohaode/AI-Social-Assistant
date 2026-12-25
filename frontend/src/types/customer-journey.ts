/**
 * 客户旅程设计前端类型定义。
 *
 * 与后端 customer-journey 模块实体与服务保持一致。
 * 后端来源：
 * - backend/src/modules/customer-journey/entities/journey.entity.ts
 * - backend/src/modules/customer-journey/entities/journey-node.entity.ts
 * - backend/src/modules/customer-journey/entities/journey-execution.entity.ts
 * - backend/src/modules/customer-journey/entities/customer-state.entity.ts
 * - backend/src/modules/customer-journey/dto/journey.dto.ts
 * - backend/src/modules/customer-journey/customer-journey.service.ts
 */

/** 旅程状态 */
export type JourneyStatus = 'draft' | 'active' | 'paused' | 'archived';

/** 触发器类型 */
export type JourneyTriggerType = 'event' | 'time' | 'tag' | 'behavior';

/** 旅程节点类型 */
export type JourneyNodeType =
    | 'start'
    | 'message'
    | 'tag'
    | 'human'
    | 'wait'
    | 'branch'
    | 'end';

/** 旅程执行状态 */
export type JourneyExecutionStatus = 'running' | 'completed' | 'churned' | 'error';

/** 客户状态变更类型 */
export type CustomerStateChangeType =
    | 'entered'
    | 'transitioned'
    | 'completed'
    | 'churned'
    | 'error';

/** 旅程触发器配置（存储为 journey.trigger JSON） */
export interface JourneyTrigger {
    type: JourneyTriggerType;
    params: Record<string, unknown>;
}

/** 目标客户过滤条件 */
export type JourneyTargetFilter = Record<string, unknown>;

/** 消息节点配置 */
export interface MessageNodeConfig {
    channel: 'wechat' | 'sms' | 'email';
    content: string;
}

/** 标签节点配置 */
export interface TagNodeConfig {
    tagId: string;
    action: 'add' | 'remove';
}

/** 等待节点配置 */
export interface WaitNodeConfig {
    duration: number;
    unit: 'seconds' | 'minutes' | 'hours' | 'days';
}

/** 分支节点条件 */
export interface BranchCondition {
    field: string;
    op: 'eq' | 'neq' | 'contains' | 'gt' | 'lt';
    value: string | number;
    nextNodeId: string;
}

/** 分支节点配置 */
export interface BranchNodeConfig {
    conditions: BranchCondition[];
    defaultNextNodeId?: string;
}

/** 转人工节点配置 */
export interface HumanNodeConfig {
    staffId?: string;
    message: string;
}

/** 旅程节点配置联合类型 */
export type JourneyNodeConfig =
    | MessageNodeConfig
    | TagNodeConfig
    | WaitNodeConfig
    | BranchNodeConfig
    | HumanNodeConfig
    | Record<string, unknown>;

/**
 * 旅程信息。
 */
export interface JourneyInfo {
    id: string;
    tenantId: string;
    name: string;
    code: string;
    description: string | null;
    status: JourneyStatus;
    /** JSON 字符串：JourneyTrigger */
    trigger: string;
    /** JSON 字符串：JourneyTargetFilter */
    targetFilter: string;
    createdBy: string;
    entryCount: number;
    completedCount: number;
    churnedCount: number;
    createdAt: string;
    updatedAt: string;
}

/**
 * 旅程节点信息。
 */
export interface JourneyNodeInfo {
    id: string;
    tenantId: string;
    journeyId: string;
    nodeKey: string;
    name: string;
    type: JourneyNodeType;
    /** JSON 字符串：节点配置 */
    config: string;
    /** JSON 字符串：后继节点 ID 数组 */
    nextNodeIds: string;
    positionX: number;
    positionY: number;
    sortOrder: number;
    createdAt: string;
    updatedAt: string;
}

/**
 * 旅程执行信息。
 */
export interface JourneyExecutionInfo {
    id: string;
    tenantId: string;
    journeyId: string;
    externalContactId: string;
    currentNodeId: string | null;
    status: JourneyExecutionStatus;
    /** JSON 字符串：执行状态数据 */
    state: string;
    enteredAt: string;
    lastTransitionAt: string | null;
    exitedAt: string | null;
    errorReason: string | null;
    transitionCount: number;
    createdAt: string;
    updatedAt: string;
}

/**
 * 客户状态变更日志。
 */
export interface CustomerStateInfo {
    id: string;
    tenantId: string;
    journeyId: string;
    executionId: string;
    externalContactId: string;
    changeType: CustomerStateChangeType;
    fromNodeId: string | null;
    toNodeId: string | null;
    remark: string | null;
    changedAt: string;
    createdAt: string;
}

/**
 * 旅程分析数据（与后端 getJourneyAnalytics 返回结构一致）。
 */
export interface JourneyAnalytics {
    entryCount: number;
    completedCount: number;
    churnedCount: number;
    /** 完成率（百分比 0-100） */
    completionRate: number;
    /** 流失率（百分比 0-100） */
    churnRate: number;
    /** 平均耗时（秒） */
    averageDuration: number;
    /** 流失节点分布 */
    churnNodes: Array<{ nodeId: string; count: number }>;
}

/** 旅程详情（含节点）—— 与后端 findJourneyWithNodes 返回结构一致 */
export interface JourneyWithNodes {
    journey: JourneyInfo;
    nodes: JourneyNodeInfo[];
}

// ── 请求 DTO ──

/** 节点 DTO（与后端 JourneyNodeDto 对齐） */
export interface JourneyNodeDto {
    id?: string;
    nodeKey: string;
    name: string;
    type: JourneyNodeType;
    config?: Record<string, unknown>;
    nextNodeIds?: string[];
    positionX?: number;
    positionY?: number;
    sortOrder?: number;
}

export interface CreateJourneyRequest {
    name: string;
    code: string;
    description?: string;
    triggerType: JourneyTriggerType;
    triggerParams?: Record<string, unknown>;
    targetFilter?: Record<string, unknown>;
    nodes?: JourneyNodeDto[];
}

export interface UpdateJourneyRequest {
    name?: string;
    description?: string;
    status?: JourneyStatus;
    triggerParams?: Record<string, unknown>;
    targetFilter?: Record<string, unknown>;
    /** 传 nodes 会触发先删后建 */
    nodes?: JourneyNodeDto[];
}

export interface EnterJourneyRequest {
    journeyId: string;
    externalContactId: string;
}

export interface TransitionNodeRequest {
    executionId: string;
    toNodeId: string;
    remark?: string;
}

export interface QueryJourneysParams {
    status?: JourneyStatus;
    keyword?: string;
    page?: number;
    limit?: number;
}

export interface QueryExecutionsParams {
    status?: JourneyExecutionStatus;
    page?: number;
    limit?: number;
}

// ── 分页响应 ──

export interface PaginatedJourneys {
    items: JourneyInfo[];
    total: number;
}

export interface PaginatedExecutions {
    items: JourneyExecutionInfo[];
    total: number;
}

// ── 标签映射 ──

export const JOURNEY_STATUS_LABELS: Record<JourneyStatus, string> = {
    draft: '草稿',
    active: '已启用',
    paused: '已暂停',
    archived: '已归档',
};

export const JOURNEY_TRIGGER_LABELS: Record<JourneyTriggerType, string> = {
    event: '事件触发',
    time: '时间触发',
    tag: '标签触发',
    behavior: '行为触发',
};

export const JOURNEY_NODE_TYPE_LABELS: Record<JourneyNodeType, string> = {
    start: '开始',
    message: '发送消息',
    tag: '打标签',
    human: '转人工',
    wait: '等待',
    branch: '条件分支',
    end: '结束',
};

export const EXECUTION_STATUS_LABELS: Record<JourneyExecutionStatus, string> = {
    running: '进行中',
    completed: '已完成',
    churned: '已流失',
    error: '异常终止',
};

export const STATE_CHANGE_LABELS: Record<CustomerStateChangeType, string> = {
    entered: '进入旅程',
    transitioned: '节点流转',
    completed: '旅程完成',
    churned: '流失退出',
    error: '异常退出',
};
