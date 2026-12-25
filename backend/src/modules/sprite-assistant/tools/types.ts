/**
 * Agent 工具系统类型定义
 *
 * 设计意图：
 * - 工具是 Agent 操作真实世界（数据库/AI/前端）的唯一接口
 * - 每个工具自描述：名称、参数schema、返回类型、权限要求
 * - 工具按类别（query/generate/task/navigate）分组，便于权限治理与意图路由
 *
 * 严格类型：所有工具参数与返回均显式标注，禁用 any（除业务透传场景）
 */

/**
 * JSON Schema 简化类型（本地定义，避免引入 json-schema-to-ts 依赖）
 * 兼容 OpenAPI 3.0 风格的参数描述
 */
export interface ToolParamsSchema {
    type?: 'object' | 'array' | 'string' | 'number' | 'boolean' | 'integer';
    properties?: Record<string, ToolParamsSchema>;
    required?: string[];
    description?: string;
    enum?: unknown[];
    default?: unknown;
    items?: ToolParamsSchema;
    additionalProperties?: boolean | ToolParamsSchema;
}

/** 工具类别：决定权限模型与失败降级策略 */
export type ToolCategory = 'query' | 'generate' | 'task' | 'navigate';

/** 工具执行上下文：每次调用时由编排引擎注入 */
export interface ToolContext {
    userId: string;
    sessionId: string;
    /** 当前用户在系统中的角色，用于权限校验 */
    userRole?: string;
    /** 信任级别：full / partial / confirm（决定写操作是否需要二次确认） */
    trustLevel: 'full' | 'partial' | 'confirm';
    /** 来源页面（用于导航类工具的相对跳转） */
    currentPage?: string;
    /** 调用链路 ID，用于审计 */
    traceId: string;
}

/** 工具执行结果：统一信封 */
export interface ToolResult<T = unknown> {
    /** 是否成功执行 */
    ok: boolean;
    /** 工具返回的数据（成功时） */
    data?: T;
    /** 错误信息（失败时） */
    error?: string;
    /** 降级提示：工具失败但提供了替代建议 */
    fallback?: string;
    /** 工具执行耗时（ms），用于审计与性能监控 */
    durationMs: number;
    /** 工具副作用标记：是否产生了数据变更（写操作） */
    sideEffect: boolean;
    /** 前端动作：工具可指示前端执行导航/高亮/通知等副作用 */
    frontendAction?: FrontendAction;
}

/** 前端动作：工具通过返回值指示前端执行副作用 */
export interface FrontendAction {
    type: 'navigate' | 'open_detail' | 'open_settings' | 'highlight' | 'notify';
    /** 目标路由或元素选择器 */
    target?: string;
    /** 通知文本（type=notify 时使用） */
    message?: string;
    /** 通知级别 */
    level?: 'info' | 'success' | 'warning' | 'error';
    /** 附加参数（如高亮时长、详情类型） */
    payload?: Record<string, unknown>;
}

/** 工具元信息：自描述工具能力，供 LLM 选择工具 */
export interface ToolMetadata {
    /** 工具唯一标识，如 query_topics */
    name: string;
    /** 简短说明（喂给 LLM，用于工具选择） */
    description: string;
    /** 工具类别 */
    category: ToolCategory;
    /** 参数 JSON Schema（OpenAPI 风格） */
    paramsSchema: ToolParamsSchema;
    /** 返回值简述（喂给 LLM） */
    returnsDescription: string;
    /** 是否需要用户确认（基于信任级别） */
    requiresConfirmation?: boolean;
    /** 失败时的降级工具名（链式降级） */
    fallbackTool?: string;
    /** 最大重试次数（默认 3） */
    maxRetries?: number;
    /** 危险等级：low/medium/high，high 永远需要确认 */
    riskLevel: 'low' | 'medium' | 'high';
    /** 工具版本，用于灰度与兼容性管理 */
    version: string;
}

/** 工具执行器函数签名 */
export type ToolHandler<P = Record<string, unknown>, R = unknown> = (
    params: P,
    context: ToolContext,
) => Promise<ToolResult<R>>;

/** 工具完整定义：元信息 + 处理器 */
export interface ToolDefinition<P = Record<string, unknown>, R = unknown> {
    metadata: ToolMetadata;
    handler: ToolHandler<P, R>;
}

/** 工具调用请求（来自 LLM 决策） */
export interface ToolInvocation {
    toolName: string;
    params: Record<string, unknown>;
    /** LLM 给出的调用理由（用于审计） */
    reasoning?: string;
}

/** 工具调用记录：审计用 */
export interface ToolAuditRecord {
    traceId: string;
    userId: string;
    sessionId: string;
    toolName: string;
    category: ToolCategory;
    params: Record<string, unknown>;
    result: ToolResult;
    reasoning?: string;
    startedAt: string;
    finishedAt: string;
    success: boolean;
}

/** 工具列表项：对外暴露的简化元信息 */
export interface ToolListItem {
    name: string;
    description: string;
    category: ToolCategory;
    riskLevel: 'low' | 'medium' | 'high';
    requiresConfirmation: boolean;
    version: string;
}
