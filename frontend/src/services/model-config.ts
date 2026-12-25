import { get, post, put, del } from './api';
import type { ApiResponse } from '@/types/api';

/**
 * 模型配置中心 Service
 *
 * 设计意图：
 * - 集中管理 Provider / 路由策略 / 故障切换 / 配额 / 调用日志 / 测试场 / 版本 等接口
 * - 所有类型与后端契约对齐（后端 ModelProviderEntity / ModelCallLogEntity 等）
 * - 后端返回的扁平结构在此层转换为前端使用的嵌套结构
 *
 * 后端 API 端点（截至 2026-07-15）：
 * - GET    /model-config/providers           获取所有 Provider（返回 ModelProviderEntity[]）
 * - POST   /model-config/providers           创建 Provider
 * - PUT    /model-config/providers/:id       更新 Provider（含启用状态）
 * - DELETE /model-config/providers/:id       删除 Provider
 * - POST   /model-config/providers/:id/test  测试连接
 * - GET    /model-config/cost/dashboard      成本看板总览
 * - GET    /model-config/cost/by-model       按模型分解成本
 * - GET    /model-config/cost/by-task        按任务类型分解成本
 * - GET    /model-config/cost/daily          每日成本趋势
 * - GET    /model-config/cost/logs           调用日志查询
 * - POST   /model-config/test                模型测试场
 */

/** Provider 能力标签 */
export type ModelCapability = 'chat' | 'stream' | 'vision' | 'image-gen' | 'video-gen' | 'tts' | 'asr';

/** Provider 状态 */
export type ProviderStatus = 'active' | 'deprecated' | 'beta';

export interface ProviderModel {
    id: string;
    name: string;
    status: ProviderStatus;
    capabilities: ModelCapability[];
    /** 每 1k tokens 输入价格（元） */
    priceInput: number;
    /** 每 1k tokens 输出价格（元） */
    priceOutput: number;
    /** 每分钟请求数限制 */
    rpm: number;
    /** 每分钟 tokens 数限制 */
    tpm: number;
    isEnabled: boolean;
    providerId: string;
    providerName: string;
}

export interface Provider {
    id: string;
    name: string;
    icon: string;
    description: string;
    baseUrl: string;
    apiKeyId?: string;
    apiKeyMasked?: string;
    isEnabled: boolean;
    models: ProviderModel[];
}

/**
 * 新增 Provider 表单输入
 *
 * 设计意图：
 *   对应 spec "自定义 OpenAI 兼容 API" 能力，
 *   用户仅需填写名称、baseUrl、apiKey、modelName 四个字段。
 *   提交前先调用 testProviderConnection 验证可用性，
 *   测试通过后才允许调用 createProviderByConfig 入库。
 *
 * 信息时效：截至 2026-07-15
 */
export interface ProviderCreateInput {
    /** Provider 显示名称，如 "我的 DeepSeek" */
    name: string;
    /** OpenAI 兼容 API 的 base URL，如 https://api.deepseek.com/v1 */
    baseUrl: string;
    /** API Key 明文，提交后端加密存储 */
    apiKey: string;
    /** 模型标识，如 deepseek-chat */
    modelName: string;
}

export type TaskType = 'chat' | 'coding' | 'image' | 'video' | 'tts' | 'asr' | 'multimodal';

export interface RouteStrategyEntry {
    taskType: TaskType;
    primaryModelId: string;
    fallbackModelIds: string[];
    /** 优先级策略 */
    priority: 'low_cost' | 'high_quality' | 'balanced';
}

export interface FailoverConfig {
    modelId: string;
    failoverChain: string[];
    /** 触发条件 */
    triggers: {
        timeoutMs: number;
        rateLimitThreshold: number;
        errorRateThreshold: number;
    };
    switchLogs: Array<{
        timestamp: string;
        fromModel: string;
        toModel: string;
        reason: string;
    }>;
}

export interface CostStat {
    today: number;
    thisWeek: number;
    thisMonth: number;
    byModel: Array<{ model: string; cost: number }>;
    byTaskType: Array<{ taskType: TaskType; cost: number }>;
    byUser: Array<{ userId: string; userName: string; cost: number }>;
    byDate: Array<{ date: string; cost: number }>;
}

export interface QuotaInfo {
    modelId: string;
    monthlyQuota: number;
    usedThisMonth: number;
    resetDay: number;
    /** 超额策略 */
    excessStrategy: 'stop' | 'warn' | 'fallback';
}

export interface CallLog {
    id: string;
    timestamp: string;
    model: string;
    taskType: TaskType;
    inputTokens: number;
    outputTokens: number;
    durationMs: number;
    cost: number;
    status: 'success' | 'failed' | 'timeout';
    errorMessage?: string;
}

export interface PlaygroundResult {
    model: string;
    content: string;
    inputTokens: number;
    outputTokens: number;
    durationMs: number;
}

// ==================== 后端原始类型定义 ====================
// 这些类型对齐后端 Entity 字段，用于在 service 层做数据转换

/** 后端 ModelProviderEntity 的原始结构（扁平：一个 entity = 一个模型配置） */
interface RawProvider {
    id: string;
    providerKey: string;
    vendor: string;
    modelId: string;
    displayName: string;
    category: string;
    baseUrl: string | null;
    apiKeyId: string | null;
    customApiKey: string | null;
    apiSecret: string | null;
    parameters: { temperature?: number; topP?: number; maxTokens?: number };
    priorityStrategy: string;
    taskTypes: string[];
    sortOrder: number;
    isActive: boolean;
    isDefault: boolean;
    modelVersion: string | null;
    contextWindow: number;
    pricePer1kInput: number;
    pricePer1kOutput: number;
    rateLimitRpm: number;
    docUrl: string | null;
    createdAt: string;
    updatedAt: string;
}

/** 后端 ModelCallLogEntity 的原始结构 */
interface RawCallLog {
    id: string;
    provider: string;
    model: string;
    taskType: string;
    userId: string | null;
    parameters: { temperature?: number; topP?: number; maxTokens?: number; systemPrompt?: string };
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    duration: number;
    cost: number;
    status: 'success' | 'failed' | 'timeout';
    errorMessage: string | null;
    requestId: string | null;
    createdAt: string;
}

/** 后端 DashboardSummary 结构（/cost/dashboard 返回） */
interface RawDashboardSummary {
    totalCost: number;
    totalCalls: number;
    successCalls: number;
    failedCalls: number;
    avgCostPerCall: number;
    avgDuration: number;
    successRate: number;
    totalTokens: number;
}

/** 后端 CostBreakdown 结构（/cost/by-model、/cost/by-task 返回） */
interface RawCostBreakdown {
    name: string;
    totalCost: number;
    totalCalls: number;
    totalTokens: number;
    percentage: number;
}

/** 后端 DailyCost 结构（/cost/daily 返回） */
interface RawDailyCost {
    date: string;
    totalCost: number;
    totalCalls: number;
}

/** 后端 TestResult 结构（/test 返回） */
interface RawTestResult {
    success: boolean;
    content: string;
    model: string;
    provider: string;
    duration: number;
    promptTokens: number;
    completionTokens: number;
    errorMessage?: string;
}

// ==================== 数据转换函数 ====================

/** 后端 taskTypes 到前端 ModelCapability 的映射 */
function mapTaskTypesToCapabilities(taskTypes: string[]): ModelCapability[] {
    const mapping: Record<string, ModelCapability> = {
        chat: 'chat',
        code: 'chat',
        vision: 'vision',
        image: 'image-gen',
        video: 'video-gen',
        tts: 'tts',
        asr: 'asr',
    };
    const capabilities = new Set<ModelCapability>();
    for (const tt of taskTypes) {
        const cap = mapping[tt];
        if (cap) capabilities.add(cap);
    }
    // OpenAI 兼容协议默认支持流式
    capabilities.add('stream');
    return Array.from(capabilities);
}

/**
 * 将后端扁平的 ModelProviderEntity[] 转换为前端嵌套的 Provider[]
 * 设计意图：按 providerKey 分组，每个 Provider 包含其下所有模型
 */
function groupRawProviders(rawList: RawProvider[]): Provider[] {
    const grouped = new Map<string, RawProvider[]>();
    for (const raw of rawList) {
        if (!grouped.has(raw.providerKey)) {
            grouped.set(raw.providerKey, []);
        }
        grouped.get(raw.providerKey)!.push(raw);
    }
    return Array.from(grouped.entries()).map(([key, items]) => {
        const first = items[0];
        return {
            id: first.id,
            name: first.vendor,
            icon: '',
            description: first.displayName,
            baseUrl: first.baseUrl || '',
            apiKeyId: first.apiKeyId || undefined,
            isEnabled: items.every((i) => i.isActive),
            models: items.map((raw) => ({
                id: raw.modelId,
                name: raw.displayName,
                status: (raw.isActive ? 'active' : 'deprecated') as ProviderStatus,
                capabilities: mapTaskTypesToCapabilities(raw.taskTypes),
                priceInput: raw.pricePer1kInput,
                priceOutput: raw.pricePer1kOutput,
                rpm: raw.rateLimitRpm,
                tpm: 0,
                isEnabled: raw.isActive,
                providerId: key,
                providerName: first.vendor,
            })),
        };
    });
}

/** 将单个 RawProvider 转换为 Provider（含单一模型） */
function mapRawProviderToProvider(raw: RawProvider): Provider {
    return {
        id: raw.id,
        name: raw.vendor,
        icon: '',
        description: raw.displayName,
        baseUrl: raw.baseUrl || '',
        apiKeyId: raw.apiKeyId || undefined,
        isEnabled: raw.isActive,
        models: [
            {
                id: raw.modelId,
                name: raw.displayName,
                status: (raw.isActive ? 'active' : 'deprecated') as ProviderStatus,
                capabilities: mapTaskTypesToCapabilities(raw.taskTypes),
                priceInput: raw.pricePer1kInput,
                priceOutput: raw.pricePer1kOutput,
                rpm: raw.rateLimitRpm,
                tpm: 0,
                isEnabled: raw.isActive,
                providerId: raw.providerKey,
                providerName: raw.vendor,
            },
        ],
    };
}

/** 将后端 RawCallLog 转换为前端 CallLog */
function mapRawCallLog(raw: RawCallLog): CallLog {
    return {
        id: raw.id,
        timestamp: raw.createdAt,
        model: raw.model,
        taskType: raw.taskType as TaskType,
        inputTokens: raw.promptTokens,
        outputTokens: raw.completionTokens,
        durationMs: raw.duration,
        cost: raw.cost,
        status: raw.status,
        errorMessage: raw.errorMessage || undefined,
    };
}

/** 将后端 RawTestResult 转换为前端 PlaygroundResult */
function mapRawTestResult(raw: RawTestResult): PlaygroundResult {
    return {
        model: raw.model,
        content: raw.content,
        inputTokens: raw.promptTokens,
        outputTokens: raw.completionTokens,
        durationMs: raw.duration,
    };
}

/** 根据 range 计算日期范围（YYYY-MM-DD 格式） */
function computeDateRange(range: 'today' | 'week' | 'month'): { startDate: string; endDate: string } {
    const now = new Date();
    const endDate = now.toISOString().split('T')[0];
    const dayMs = 24 * 60 * 60 * 1000;
    const days = range === 'today' ? 1 : range === 'week' ? 7 : 30;
    const start = new Date(now.getTime() - days * dayMs);
    const startDate = start.toISOString().split('T')[0];
    return { startDate, endDate };
}

// ==================== API 方法 ====================

export async function listProviders() {
    const res = await get<RawProvider[]>('/model-config/providers');
    return { code: res.code, message: res.message, data: groupRawProviders(res.data || []) };
}

export function createProvider(data: Partial<Provider>) {
    return post<RawProvider>('/model-config/providers', data).then((res) => ({
        code: res.code,
        message: res.message,
        data: res.data ? mapRawProviderToProvider(res.data) : res.data,
    }));
}

/**
 * 入库前连接测试：验证未入库的 Provider 配置
 *
 * 设计意图：
 *   对应后端 POST /model-config/providers/test 端点。
 *   用户在"新增 Provider"Modal 中填写 baseUrl + apiKey + modelName 后，
 *   调用本方法发送一条测试消息验证可用性。
 *   测试通过后前端才允许提交入库。
 *
 *   字段映射：后端 ConnectionTestResult.latency → 前端 TestConnectionResult.latencyMs
 *
 * 信息时效：截至 2026-07-15
 */
export async function testProviderConnection(data: ProviderCreateInput) {
    const res = await post<{ success: boolean; message: string; latency?: number }>(
        '/model-config/providers/test',
        {
            baseUrl: data.baseUrl,
            apiKey: data.apiKey,
            modelName: data.modelName,
        },
    );
    return {
        code: res.code,
        message: res.message,
        data: res.data
            ? {
                  success: res.data.success,
                  message: res.data.message,
                  latencyMs: res.data.latency,
              }
            : res.data,
    };
}

/**
 * 通过表单输入创建 Provider（自定义 OpenAI 兼容 API）
 *
 * 设计意图：
 *   将 ProviderCreateInput 转换为后端 CreateModelProviderDto。
 *   - providerKey：由 name + modelName 生成唯一标识（小写、空格转横线）
 *   - category：默认 'llm'（OpenAI 兼容 API 默认为 LLM 类别）
 *   - customApiKey：明文传入，后端通过 ApiKeyCryptoService 加密后落库
 *   - taskTypes：默认 ['chat']
 *
 *   调用前必须先通过 testProviderConnection 验证。
 *
 * 信息时效：截至 2026-07-15
 */
export function createProviderByConfig(data: ProviderCreateInput) {
    const providerKey = `custom-${slugify(data.name)}-${slugify(data.modelName)}`;
    const dto = {
        providerKey,
        vendor: data.name,
        modelId: data.modelName,
        displayName: `${data.name} / ${data.modelName}`,
        category: 'llm' as const,
        baseUrl: data.baseUrl,
        customApiKey: data.apiKey,
        taskTypes: ['chat'],
        isActive: true,
    };
    return post<RawProvider>('/model-config/providers', dto).then((res) => ({
        code: res.code,
        message: res.message,
        data: res.data ? mapRawProviderToProvider(res.data) : res.data,
    }));
}

/** 将字符串转换为 URL 友好的 slug（小写、空格转横线、移除特殊字符） */
function slugify(input: string): string {
    return input
        .toLowerCase()
        .trim()
        .replace(/[\s_]+/g, '-')
        .replace(/[^\w-]/g, '')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');
}

export function updateProvider(id: string, data: Partial<Provider>) {
    return put<RawProvider>(`/model-config/providers/${id}`, data).then((res) => ({
        code: res.code,
        message: res.message,
        data: res.data ? mapRawProviderToProvider(res.data) : res.data,
    }));
}

export function deleteProvider(id: string) {
    return del<void>(`/model-config/providers/${id}`);
}

/**
 * 切换 Provider 启用状态
 * 设计意图：后端无独立 toggle 端点，复用 PUT /providers/:id 更新 isActive 字段
 */
export function toggleProvider(id: string, enabled: boolean) {
    return put<void>(`/model-config/providers/${id}`, { isActive: enabled });
}

export function getRouteStrategies() {
    return get<RouteStrategyEntry[]>('/model-config/route');
}

export function updateRouteStrategy(taskType: TaskType, data: Partial<RouteStrategyEntry>) {
    return put<RouteStrategyEntry>('/model-config/route', data);
}

export function getFailoverConfig(_modelId: string) {
    return get<FailoverConfig>('/model-config/failover');
}

export function updateFailoverConfig(modelId: string, data: Partial<FailoverConfig>) {
    return put<FailoverConfig>('/model-config/failover', data);
}

/**
 * 获取成本看板统计数据
 * 设计意图：后端 /cost/dashboard 仅返回总览（DashboardSummary），
 * 前端 CostStat 需要多维度分解，因此并行调用 4 个 API 聚合数据。
 * 后端未暴露 /cost/by-user 端点，byUser 暂为空数组。
 */
export async function getCostStats(range: 'today' | 'week' | 'month' = 'month') {
    const { startDate, endDate } = computeDateRange(range);
    const params = { startDate, endDate };

    const [dashboardRes, byModelRes, byTaskRes, dailyRes] = await Promise.all([
        get<RawDashboardSummary>('/model-config/cost/dashboard', { params }),
        get<RawCostBreakdown[]>('/model-config/cost/by-model', { params }),
        get<RawCostBreakdown[]>('/model-config/cost/by-task', { params }),
        get<RawDailyCost[]>('/model-config/cost/daily', { params }),
    ]);

    const totalCost = dashboardRes.data?.totalCost ?? 0;
    const stat: CostStat = {
        today: range === 'today' ? totalCost : 0,
        thisWeek: range === 'week' ? totalCost : 0,
        thisMonth: range === 'month' ? totalCost : 0,
        byModel: (byModelRes.data || []).map((x) => ({ model: x.name, cost: x.totalCost })),
        byTaskType: (byTaskRes.data || []).map((x) => ({
            taskType: x.name as TaskType,
            cost: x.totalCost,
        })),
        byUser: [],
        byDate: (dailyRes.data || []).map((x) => ({ date: x.date, cost: x.totalCost })),
    };

    return { code: dashboardRes.code, message: dashboardRes.message, data: stat };
}

export function listQuotas() {
    return get<QuotaInfo[]>('/model-config/quota');
}

export function updateQuota(modelId: string, data: Partial<QuotaInfo>) {
    return put<QuotaInfo>(`/model-config/quota/${modelId}`, data);
}

export interface CallLogQuery {
    model?: string;
    status?: CallLog['status'];
    startDate?: string;
    endDate?: string;
    page?: number;
    pageSize?: number;
}

/**
 * 查询调用日志
 * 设计意图：后端 /cost/logs 返回 ModelCallLogEntity[]，需转换为前端 CallLog[]
 * 参数映射：pageSize → limit（后端 DTO 使用 limit）
 */
export async function listCallLogs(query: CallLogQuery = {}) {
    const params: Record<string, unknown> = {};
    if (query.model) params.model = query.model;
    if (query.status) params.status = query.status;
    if (query.startDate) params.startDate = query.startDate;
    if (query.endDate) params.endDate = query.endDate;
    if (query.page) params.page = query.page;
    if (query.pageSize) params.limit = query.pageSize;

    const res = await get<{ items: RawCallLog[]; total: number }>('/model-config/cost/logs', { params });
    return {
        code: res.code,
        message: res.message,
        data: {
            items: (res.data?.items || []).map(mapRawCallLog),
            total: res.data?.total ?? 0,
        },
    };
}

/**
 * 模型测试场（不占用配额）
 * 设计意图：后端 /test 接收 ModelTestDto（providerKey + prompt），
 * 返回 TestResult，需转换为前端 PlaygroundResult。
 * 注意：后端按 providerKey 查找 Provider，前端传入 modelId，
 * 若后端未配置对应 providerKey 会返回错误。
 */
export async function runPlayground(data: {
    modelId: string;
    prompt: string;
    temperature?: number;
    maxTokens?: number;
}) {
    const res = await post<RawTestResult>('/model-config/test', {
        providerKey: data.modelId,
        prompt: data.prompt,
        temperature: data.temperature,
        maxTokens: data.maxTokens,
    });
    return {
        code: res.code,
        message: res.message,
        data: res.data ? mapRawTestResult(res.data) : res.data,
    };
}
