/**
 * Task 24.1-24.2: 多智能体工作流类型定义
 *
 * 设计意图：
 * - 定义 AgentNode / WorkflowGraph / NodeStatus / WorkflowExecution 核心接口
 * - 与 langgraph.service.ts 的 WorkflowDef 互补：WorkflowGraph 描述静态拓扑，
 *   WorkflowExecution 描述运行时状态
 * - NodeStatus 五态覆盖完整生命周期：pending → running → completed / failed / skipped
 *
 * 参考来源：LangGraph 多 Agent 编排理念（Python 库 TypeScript 简化版）
 * 数据截止时间：2026-07-16
 */

/** 节点状态机五态 */
export type NodeStatus = 'pending' | 'running' | 'completed' | 'failed' | 'skipped';

/** Agent 角色枚举（与 multi-agent.service.ts AgentRole 对齐） */
export type WorkflowAgentRole =
    | 'orchestrator'
    | 'researcher'
    | 'creator'
    | 'reviewer'
    | 'publisher'
    | 'analyst'
    | 'checker';

/** Agent 节点定义（静态拓扑） */
export interface AgentNode {
    /** 节点唯一标识 */
    id: string;
    /** 节点展示名称 */
    name: string;
    /** Agent 角色 */
    role: WorkflowAgentRole;
    /** 注入 LLM 的系统提示词 */
    systemPrompt: string;
    /** 期望输入字段名列表 */
    inputs: string[];
    /** 期望输出字段名列表 */
    outputs: string[];
    /** 后继节点 id 列表（构成 DAG） */
    nextNodeIds: string[];
    /** 最大重试次数（默认 3） */
    maxRetries?: number;
    /** 失败回退策略 */
    fallbackStrategy?: FallbackStrategy;
}

/** 失败回退策略 */
export type FallbackStrategy = 'simplify' | 'switch_model' | 'skip' | 'abort';

/** 工作流图（静态拓扑定义） */
export interface WorkflowGraph {
    /** 图的唯一标识 */
    id: string;
    /** 图名称 */
    name: string;
    /** 节点列表 */
    nodes: AgentNode[];
    /** 边列表（from → to） */
    edges: WorkflowEdge[];
    /** 起始节点 id */
    startNodeId: string;
    /** 终止节点 id */
    endNodeId: string;
}

/** 工作流边定义 */
export interface WorkflowEdge {
    from: string;
    to: string;
    /** 边的描述（可选） */
    label?: string;
}

/** 单节点执行结果 */
export interface NodeResult {
    nodeId: string;
    status: NodeStatus;
    output?: unknown;
    error?: string;
    startedAt?: string;
    completedAt?: string;
    retries: number;
}

/** 工作流执行实例（运行时状态） */
export interface WorkflowExecution {
    /** 执行实例 id */
    id: string;
    /**
     * 执行归属者（发起用户 id，C-02 所有权校验依据）
     * Task 3.5 持久化时对应实体 owner 列（NOT NULL），get/retry/fallback
     * 均要求 owner === actorId，不匹配统一 404。
     */
    owner: string;
    /** 关联的工作流图 */
    graph: WorkflowGraph;
    /** 当前执行到的节点 id */
    currentNodeId: string | null;
    /** 各节点状态映射 */
    nodeStatuses: Record<string, NodeStatus>;
    /** 各节点执行结果 */
    results: Record<string, NodeResult>;
    /** 共享状态（节点间传递数据） */
    sharedState: Record<string, unknown>;
    /** 开始时间 */
    startedAt: string;
    /** 完成时间 */
    completedAt: string | null;
    /** 整体状态 */
    status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
    /** 错误信息 */
    errorMessage?: string;
}

/** 任务分解结果（Task 24.2 decomposeTask 返回值） */
export interface TaskDecomposition {
    /** 原始任务描述 */
    task: string;
    /** 分解后的节点列表 */
    nodes: AgentNode[];
    /** 推荐的工作流图 */
    graph: WorkflowGraph;
    /** 分解理由 */
    reasoning: string;
}

/** 工作流模板标识 */
export type WorkflowTemplateId =
    | 'content_creation'
    | 'data_analysis'
    | 'customer_response';
