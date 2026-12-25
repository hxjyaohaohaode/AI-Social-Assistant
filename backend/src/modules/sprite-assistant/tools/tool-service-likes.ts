/**
 * Agent 工具初始化器共用的业务 Service "Like" 接口集合
 *
 * 设计意图：
 *   1. 工具初始化器通过 @Optional() 注入业务 Service，但若直接引用具体 Service 类，
 *      会因 DTO 字段差异（如 limit/pageSize、type/contentType、minScore/scoreMin 等）
 *      暴露历史遗留的类型不匹配问题。
 *   2. 采用 "Like" 模式：仅声明本模块实际调用的方法及其最小入参/出参形态，
 *      既保证类型安全，又避免引入循环依赖与 DTO 适配负担。
 *   3. 所有接口均为纯类型（无运行时副作用），import 不增加 bundle 体积。
 *
 * 约束：
 *   - 严格遵守 TypeScript 严格模式，禁用 any
 *   - 字段命名与实际调用处保持一致（即使存在历史命名差异，也不在此次类型化中修正）
 *
 * 信息时效：截至 2026-07-18
 */

/**
 * 生成类业务 Service Like 接口（generation-tools.initializer.ts 使用）
 */
export interface CopywritingServiceLike {
    generate(dto: {
        topic: string;
        platform: string;
        style?: string;
        copyType?: string;
        hotspotId?: string;
    }): Promise<unknown>;
}

export interface ImageGenerationServiceLike {
    generate(dto: {
        prompt: string;
        negativePrompt?: string;
        style?: string;
        aspectRatio?: string;
        count?: number;
    }): Promise<unknown>;
}

export interface VideoGenerationServiceLike {
    generate(dto: {
        prompt: string;
        duration?: number;
        mode?: string;
        aspectRatio?: string;
    }): Promise<unknown>;
}

export interface TtsServiceLike {
    synthesize(options: {
        text: string;
        voice?: string;
        rate?: number;
        pitch?: number;
    }): Promise<unknown>;
}

export interface ViralAnalyzerServiceLike {
    analyze(userId: string, dto: { content: string; platform: string }): Promise<unknown>;
}

export interface LLMRouterServiceLike {
    chat(
        prompt: string,
        options?: { taskType?: string; strategy?: string; tier?: string },
    ): Promise<unknown>;
}

/**
 * 查询类业务 Service Like 接口（query-tools.initializer.ts / query-tools-2.initializer.ts 使用）
 */
export interface TopicPlannerServiceLike {
    list(
        userId: string,
        options?: {
            limit?: number;
            pageSize?: number;
            status?: string;
            keyword?: string;
            platform?: string;
            source?: string;
            page?: number;
        },
    ): Promise<unknown>;
    create(userId: string, dto: Record<string, unknown>): Promise<{
        id?: string;
        title?: string;
        status?: string;
        [key: string]: unknown;
    }>;
    /** Task 4.3 agent→loop：智能体基于反馈数据生成新选题（血缘落库路径） */
    createTopicFromAgentFeedback(userId: string, input: {
        sourceTopicId: string;
        title: string;
        description: string;
        platform: string;
        contentFormat?: string;
        keywords?: string[];
        differentiation?: string;
        targetAudience?: string;
        difficulty?: number;
        expectedEffect?: number;
        agentMeta: {
            tool: string;
            traceId?: string;
            sourceHotScore?: number;
            sourceFeedback?: Record<string, unknown>;
        };
    }): Promise<{ id?: string; title?: string; status?: string; source?: string; [key: string]: unknown }>;
    /** Task 4.3 agent→loop：读取选题反馈快照（owner 口径：仅本人选题可见） */
    findOneByUser?(userId: string, topicId: string): Promise<{
        id?: string;
        title?: string;
        description?: string;
        platform?: string;
        keywords?: string[];
        contentFormat?: string;
        hotScore?: number;
        feedbackMeta?: Record<string, unknown> | null;
        [key: string]: unknown;
    } | null>;
}

export interface ContentServiceLike {
    /** Task 4.3 agent→loop：按 owner 口径查内容（跨 owner 抛 NotFoundException，404 语义） */
    findById?(
        id: string,
        actor?: { id: string; permissions?: readonly string[] },
    ): Promise<{ id?: string; title?: string; status?: string; platform?: string; createdBy?: string; [key: string]: unknown }>;
    findAll(
        page: number,
        limit: number,
        filters?: {
            status?: string;
            type?: string;
            contentType?: string;
            platform?: string;
            keyword?: string;
        },
    ): Promise<unknown>;
    create(
        dto: Record<string, unknown> & { status?: string },
        userId: string,
    ): Promise<{ id?: string; title?: string; status?: string; [key: string]: unknown }>;
}

export interface LeadEngineServiceLike {
    /** Task 4.3 agent→loop：按 ID 查线索（含归属 userId，供 rescore 前置 owner 校验） */
    findById?(id: string): Promise<{ id?: string; userId?: string | null; score?: number; grade?: string; [key: string]: unknown }>;
    findAll(query: Record<string, unknown>): Promise<{
        items?: Array<Record<string, unknown>>;
        total?: number;
        [key: string]: unknown;
    }>;
    capture(dto: {
        source: string;
        platform: string;
        contactInfo?: string;
        content: string;
    }): Promise<{ id?: string; source?: string; status?: string; [key: string]: unknown }>;
}

export interface AnalyticsServiceLike {
    /** Task 4.3 agent→loop：按内容查数据追踪记录（发布后平台指标回收链路） */
    listTrackingRecords?(options?: {
        contentId?: string;
        platform?: string;
        page?: number;
        pageSize?: number;
    }): Promise<{
        items?: Array<{
            id?: string;
            contentId?: string;
            publishRecordId?: string;
            platform?: string;
            status?: string;
            metrics?: Record<string, number>;
            [key: string]: unknown;
        }>;
        total?: number;
        [key: string]: unknown;
    }>;
    getOverview(): Promise<unknown>;
    getTrends(days?: number): Promise<unknown>;
    getRanking(type?: string, limit?: number, platform?: string): Promise<unknown>;
    getAnomalies(days?: number, threshold?: number): Promise<unknown[]>;
    getPlatformDistribution(): Promise<unknown[]>;
    getAccountHealth(): Promise<unknown>;
}

export interface AssetsServiceLike {
    findAll(
        page: number,
        limit: number,
        categoryOrFilter?: string | Record<string, unknown>,
        type?: string,
        keyword?: string,
        tags?: string[],
    ): Promise<unknown>;
    search(keyword: string, page: number, limit: number, type?: string): Promise<unknown>;
    getAssetById?(id: string): Promise<{ tags?: string[]; [key: string]: unknown } | null>;
    updateTags(id: string, tags: string[]): Promise<unknown>;
}

export interface CustomerFollowupServiceLike {
    createTask(dto: {
        leadId?: string;
        customerId?: string;
        title: string;
        description?: string;
        dueDate?: string;
        priority?: string;
        assignedTo?: string;
    }): Promise<{ id: string; title?: string; status?: string; [key: string]: unknown }>;
    listTodayTasks(userId: string): Promise<unknown[]>;
    getTasks(filter: {
        customerId?: string;
        leadId?: string;
        status?: string;
        priority?: string;
        assignedTo?: string;
        keyword?: string;
        page?: number;
        pageSize?: number;
    }): Promise<unknown>;
}

export interface PublishServiceLike {
    /** Task 4.3 agent→loop：按记录 ID 查发布记录（含状态/错误信息/发布凭据归属 createdBy） */
    getRecordById?(id: string): Promise<{
        id?: string;
        contentId?: string;
        platform?: string;
        status?: string;
        errorMessage?: string | null;
        retryCount?: number;
        publishedAt?: Date | null;
        platformPostId?: string | null;
        createdBy?: string | null;
        [key: string]: unknown;
    }>;
    schedulePublish(
        contentId: unknown,
        platform: unknown,
        accountId: unknown,
        userId: string,
        when?: Date,
    ): Promise<{ id?: string; status?: string; scheduledAt?: string; [key: string]: unknown }>;
    getRecords(
        page: number,
        limit: number,
        filters?: { status?: string; platform?: string },
    ): Promise<unknown>;
}

/**
 * 各工具入参接口（对应 paramsSchema.properties）
 *
 * 设计意图：将 LLM 决策传入的 params 显式类型化，避免 handler 内 (params: any) 写法。
 * 字段与 paramsSchema.properties 一一对应，required 字段为非可选，其余可选。
 */
export interface GenerateTextParams {
    topic: string;
    platform?: string;
    style?: string;
    copyType?: string;
    hotspotId?: string;
}

export interface GenerateImageParams {
    prompt: string;
    negativePrompt?: string;
    style?: string;
    aspectRatio?: string;
    count?: number;
}

export interface GenerateVideoParams {
    prompt: string;
    duration?: number;
    mode?: string;
    aspectRatio?: string;
}

export interface GenerateSpeechParams {
    text: string;
    voice?: string;
    rate?: number;
    pitch?: number;
}

export interface AnalyzeViralParams {
    content: string;
    platform?: string;
}

export interface AdaptMultiplatformParams {
    content: string;
    platforms?: string[];
}

export interface QueryTopicsParams {
    limit?: number;
    status?: string;
    keyword?: string;
}

export interface QueryContentsParams {
    page?: number;
    limit?: number;
    status?: string;
    type?: string;
    platform?: string;
}

export interface QueryLeadsParams {
    page?: number;
    limit?: number;
    platform?: string;
    minScore?: number;
    status?: string;
    leadId?: string;
}

export interface QueryDashboardParams {
    [key: string]: unknown;
}

export interface QueryAssetsParams {
    page?: number;
    limit?: number;
    keyword?: string;
    type?: string;
}

export interface QueryFollowupTasksParams {
    status?: string;
    today?: boolean;
}

export interface QueryPublishRecordsParams {
    page?: number;
    limit?: number;
    status?: string;
}

export interface QueryAnalyticsParams {
    metric?: 'trends' | 'ranking' | 'platform_distribution';
    days?: number;
    limit?: number;
}

export interface QueryAiHistoryParams {
    limit?: number;
    taskType?: string;
    status?: string;
}

export interface QueryCustomerProfileParams {
    leadId: string;
}

/**
 * Task 4.3 agent→loop：闭环工具（closed-loop-tools.initializer.ts）使用的 Like 接口
 *
 * 设计意图：
 *   - ReviewServiceLike / LeadScoringServiceLike 为闭环节点服务最小形态
 *   - 可选成员（findById? / getRecordById? / listTrackingRecords? / findOneByUser?）
 *     与真实服务渐进对齐：真实服务具备即走真实链路，缺失时工具返回 fallback 提示
 */

/** 审核质检服务最小形态（trigger_content_review 使用） */
export interface ReviewServiceLike {
    submit(userId: string, dto: {
        contentId: string;
        platform: string;
        contentTitle?: string;
        reviewType?: string;
    }): Promise<{ id?: string; status?: string; stage?: string; [key: string]: unknown }>;
}

/** 线索评分服务最小形态（rescore_lead 使用） */
export interface LeadScoringServiceLike {
    scoreLead(leadId: string): Promise<{
        leadId: string;
        totalScore: number;
        intent: string;
        dimensions: Record<string, number>;
        contactBonus: number;
        reasoning: string;
    }>;
}

export interface CreateTopicFromFeedbackParams {
    sourceTopicId: string;
    title?: string;
    description?: string;
    keywords?: string[];
    differentiation?: string;
}

export interface TriggerContentReviewParams {
    contentId: string;
    reviewType?: string;
}

export interface QueryPublishStatusParams {
    contentId?: string;
    recordId?: string;
}

export interface RescoreLeadParams {
    leadId: string;
}