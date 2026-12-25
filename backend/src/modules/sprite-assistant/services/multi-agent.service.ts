import { Injectable, Logger } from '@nestjs/common';
import { LangGraphService, WorkflowDef, WorkflowStatus } from './langgraph.service';
import { Mem0Service } from './mem0.service';
import { Context7Service } from './context7.service';
import { GraphRagService } from './graphrag.service';

/**
 * 多 Agent 协作服务
 *
 * 设计理念（基于 LangGraph 多 Agent 编排）：
 * - 主 Agent：理解意图 + 任务分解
 * - 研究 Agent：检索知识（mem0 + graphrag + context7）
 * - 创作 Agent：生成内容
 * - 审核 Agent：验证质量
 * - 发布 Agent：执行操作
 * - Agent 间通过共享状态传递
 * - 执行前展示分解计划，用户可确认 / 修改 / 取消
 */
export type AgentRole = 'orchestrator' | 'researcher' | 'creator' | 'reviewer' | 'publisher';

export interface AgentPlan {
    taskId: string;
    input: string;
    /** 分解后的子任务计划（执行前展示给用户） */
    steps: Array<{
        order: number;
        agent: AgentRole;
        action: string;
        description: string;
        expectedOutput: string;
    }>;
    createdAt: string;
}

export interface MultiAgentRunResult {
    taskId: string;
    plan: AgentPlan;
    workflow: WorkflowStatus;
    finalOutput: unknown;
}

interface SharedState {
    /** 用户输入（首次由 orchestrator 写入） */
    input?: string;
    intent?: string;
    knowledge?: Array<{ source: string; content: string }>;
    draft?: string;
    review?: { passed: boolean; issues: string[] };
    result?: unknown;
    [key: string]: unknown;
}

@Injectable()
export class MultiAgentService {
    private readonly logger = new Logger(MultiAgentService.name);

    constructor(
        private readonly langGraphService: LangGraphService,
        private readonly mem0Service: Mem0Service,
        private readonly context7Service: Context7Service,
        private readonly graphRagService: GraphRagService,
    ) { }

    /**
     * 第一阶段：仅生成执行计划（不执行）
     * 用于"可视化可控"——展示分解计划，等用户确认
     */
    async plan(userId: string, input: string): Promise<AgentPlan> {
        const taskId = `plan-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        // 简单意图识别（生产环境应调用 NLU）
        const intent = this.recognizeIntent(input);
        const steps: AgentPlan['steps'] = [
            {
                order: 1,
                agent: 'orchestrator',
                action: '理解意图',
                description: `解析用户输入，识别意图: ${intent}`,
                expectedOutput: '意图标签 + 关键实体',
            },
            {
                order: 2,
                agent: 'researcher',
                action: '检索知识',
                description: '从记忆 / 知识图谱 / 文档检索相关信息',
                expectedOutput: '相关知识片段列表',
            },
            {
                order: 3,
                agent: 'creator',
                action: '生成内容',
                description: '基于检索结果生成回答 / 内容',
                expectedOutput: '草稿内容',
            },
            {
                order: 4,
                agent: 'reviewer',
                action: '验证质量',
                description: '审核草稿的准确性 / 合规性',
                expectedOutput: '审核结论 + 问题清单',
            },
            {
                order: 5,
                agent: 'publisher',
                action: '执行操作',
                description: '根据用户意图执行最终操作（仅查询类自动；修改类需确认）',
                expectedOutput: '执行结果',
            },
        ];
        return { taskId, input, steps, createdAt: new Date().toISOString() };
    }

    /**
     * 第二阶段：执行已确认的计划
     * @param userId 用户 id
     * @param plan 计划对象（来自 plan 阶段）
     */
    async execute(userId: string, plan: AgentPlan): Promise<MultiAgentRunResult> {
        const def: WorkflowDef = {
            taskType: 'multi_agent',
            nodes: [
                { id: 'orchestrator', name: '主Agent', handler: this.orchestratorHandler(userId, plan.input), maxRetries: 2 },
                { id: 'researcher', name: '研究Agent', handler: this.researcherHandler(userId), maxRetries: 3 },
                { id: 'creator', name: '创作Agent', handler: this.creatorHandler(userId), maxRetries: 2 },
                { id: 'reviewer', name: '审核Agent', handler: this.reviewerHandler(), maxRetries: 2 },
                { id: 'publisher', name: '发布Agent', handler: this.publisherHandler(), maxRetries: 1 },
            ],
        };

        const taskId = await this.langGraphService.create(userId, def, plan.input);
        const workflow = await this.langGraphService.runAll(taskId, def);
        const finalOutput = workflow.result?.['publisher'] || workflow.result?.['creator'] || null;
        return { taskId, plan, workflow, finalOutput };
    }

    /** 取消执行 */
    async cancel(taskId: string): Promise<void> {
        await this.langGraphService.cancel(taskId);
    }

    /** 查询执行状态 */
    async getStatus(taskId: string): Promise<WorkflowStatus | null> {
        return this.langGraphService.getWorkflowStatus(taskId);
    }

    // ====== Agent 节点处理器 ======

    private orchestratorHandler(_userId: string, input: string) {
        return async (_input: unknown, state: SharedState): Promise<unknown> => {
            const intent = this.recognizeIntent(input);
            state.intent = intent;
            return { intent, input };
        };
    }

    private researcherHandler(userId: string) {
        return async (_input: unknown, state: SharedState): Promise<unknown> => {
            const query = state.input as string;
            // 并行检索：mem0 + graphrag + context7
            const [memories, graphNodes, docs] = await Promise.all([
                this.mem0Service.search(userId, query, 3).catch(() => []),
                this.graphRagService.search(query, 3).catch(() => []),
                this.context7Service.retrieveForAnswer(query).catch(() => ({ snippets: [], sources: [], fallback: true })),
            ]);
            const knowledge: Array<{ source: string; content: string }> = [];
            for (const m of memories) knowledge.push({ source: 'memory', content: m.memory.content });
            for (const n of graphNodes) knowledge.push({ source: 'graph', content: `${n.label}: ${n.description}` });
            for (const s of (docs.snippets || [])) knowledge.push({ source: 'docs', content: s });
            state.knowledge = knowledge;
            return { knowledge, fallback: docs.fallback };
        };
    }

    private creatorHandler(userId: string) {
        return async (_input: unknown, state: SharedState): Promise<unknown> => {
            // 简化版创作：拼接知识与意图生成草稿
            // 生产环境应调用 LLMRouterService.chat
            const knowledge = (state.knowledge || []).map((k) => `[${k.source}] ${k.content}`).join('\n');
            const draft = `基于意图「${state.intent || '未知'}」与 ${state.knowledge?.length || 0} 条知识生成草稿：\n${state.input}\n\n参考依据:\n${knowledge || '（无相关知识，请人工复核）'}`;
            state.draft = draft;
            this.logger.log(`创作Agent完成: userId=${userId}`);
            return { draft };
        };
    }

    private reviewerHandler() {
        return async (_input: unknown, state: SharedState): Promise<unknown> => {
            const issues: string[] = [];
            if (!state.draft) issues.push('草稿为空');
            if (state.draft && state.draft.length < 20) issues.push('草稿内容过短');
            if (state.knowledge && state.knowledge.length === 0) issues.push('无相关知识支撑，存在幻觉风险');
            const passed = issues.length === 0;
            state.review = { passed, issues };
            return { passed, issues };
        };
    }

    private publisherHandler() {
        return async (_input: unknown, state: SharedState): Promise<unknown> => {
            // 发布节点仅返回最终结果，真实执行操作由调用方根据 trust 等级决定
            const result = {
                draft: state.draft,
                review: state.review,
                intent: state.intent,
                ready: state.review?.passed ?? false,
            };
            state.result = result;
            return result;
        };
    }

    private recognizeIntent(input: string): string {
        const lower = input.toLowerCase();
        if (/发布|上传/.test(input)) return 'publish';
        if (/生成|创作|写/.test(input)) return 'generate';
        if (/查询|查看|统计|分析/.test(input)) return 'query';
        if (/删除|修改|更新/.test(input)) return 'mutate';
        if (/help|帮助/.test(lower)) return 'help';
        return 'unknown';
    }
}
