import { Injectable, Logger } from '@nestjs/common';
import { Observable } from 'rxjs';
import { Mem0Service } from './mem0.service';
import { Context7Service } from './context7.service';
import { GraphRagService } from './graphrag.service';
import { HermesService } from './hermes.service';
import { EvolutionService, LessonInput } from './evolution.service';
import { MultiAgentService } from './multi-agent.service';
import { TrustService } from './trust.service';

/**
 * 助手对话编排服务
 *
 * 设计意图：
 * - 整合 mem0 / context7 / graphrag / hermes / evolution / multi-agent / trust
 * - 对话流程：trust 检查 → 记录历史 → 多Agent 计划 → 检索知识 → 生成回答 → 进化评估
 * - SSE 流式：分阶段推送进度 / 知识片段 / 最终回答
 */
export interface ChatRequest {
    message: string;
    sessionId?: string;
    stream?: boolean;
}

export interface ChatResponse {
    answer: string;
    sessionId: string;
    intent: string;
    knowledge: Array<{ source: string; content: string }>;
    workflowTaskId?: string;
    fallback?: boolean;
    tokensUsed: number;
    responseTimeMs: number;
}

export interface ChatStreamEvent {
    type: 'plan' | 'progress' | 'knowledge' | 'answer' | 'done' | 'error';
    payload: unknown;
}

@Injectable()
export class ChatService {
    private readonly logger = new Logger(ChatService.name);

    constructor(
        private readonly mem0Service: Mem0Service,
        private readonly context7Service: Context7Service,
        private readonly graphRagService: GraphRagService,
        private readonly hermesService: HermesService,
        private readonly evolutionService: EvolutionService,
        private readonly multiAgentService: MultiAgentService,
        private readonly trustService: TrustService,
    ) { }

    /** 非流式对话 */
    async chat(userId: string, request: ChatRequest): Promise<ChatResponse> {
        const start = Date.now();
        const sessionId = request.sessionId || `sess-${Date.now()}`;
        try {
            // 1. trust 检查（per-user 配置，2026-08-23 隔离修复）
            const trust = await this.trustService.check(userId, request.message);

            // 2. 记录用户消息
            await this.hermesService.record({
                userId,
                sessionId,
                message: request.message,
                role: 'user',
            });

            // 3. 多Agent 计划（可视化可控：实际生产应在前端确认后再执行）
            const plan = await this.multiAgentService.plan(userId, request.message);

            // 4. 知识检索（并行）
            const [memories, graphNodes, docs] = await Promise.all([
                this.mem0Service.search(userId, request.message, 3).catch(() => []),
                this.graphRagService.search(request.message, 3).catch(() => []),
                this.context7Service.retrieveForAnswer(request.message).catch(() => ({
                    snippets: [],
                    sources: [],
                    fallback: true,
                })),
            ]);

            const knowledge: Array<{ source: string; content: string }> = [];
            for (const m of memories) knowledge.push({ source: 'memory', content: m.memory.content });
            for (const n of graphNodes) knowledge.push({ source: 'graph', content: `${n.label}: ${n.description}` });
            for (const s of docs.snippets) knowledge.push({ source: 'docs', content: s });

            // 5. 生成回答（基于检索结果拼接，生产环境应调用 LLM）
            const answer = this.composeAnswer(request.message, knowledge, trust.needsConfirmation);

            // 6. 记录助手回复
            await this.hermesService.record({
                userId,
                sessionId,
                message: answer,
                role: 'assistant',
                tokensUsed: Math.ceil(answer.length / 4),
                responseTimeMs: Date.now() - start,
            });

            // 7. 进化评估（异步不阻塞）
            const lesson: LessonInput = {
                input: request.message,
                output: answer,
                feedback: 'neutral',
                hasError: false,
            };
            this.evolutionService.recordOutcome(lesson).catch((err) =>
                this.logger.warn(`进化评估失败: ${err.message}`),
            );

            return {
                answer,
                sessionId,
                intent: plan.steps[0]?.description || 'unknown',
                knowledge,
                workflowTaskId: plan.taskId,
                fallback: docs.fallback,
                tokensUsed: Math.ceil(answer.length / 4),
                responseTimeMs: Date.now() - start,
            };
        } catch (error) {
            this.logger.error(`对话失败: ${(error as Error).message}`, (error as Error).stack);
            throw error;
        }
    }

    /** 流式对话（SSE） */
    chatStream(userId: string, request: ChatRequest): Observable<ChatStreamEvent> {
        return new Observable<ChatStreamEvent>((subscriber) => {
            (async () => {
                try {
                    // 阶段 1：推送计划
                    const plan = await this.multiAgentService.plan(userId, request.message);
                    subscriber.next({ type: 'plan', payload: plan });
                    subscriber.next({ type: 'progress', payload: { stage: 'planning', message: '已生成执行计划' } });

                    // 阶段 2：知识检索
                    subscriber.next({ type: 'progress', payload: { stage: 'researching', message: '正在检索相关知识' } });
                    const [memories, graphNodes, docs] = await Promise.all([
                        this.mem0Service.search(userId, request.message, 3).catch(() => []),
                        this.graphRagService.search(request.message, 3).catch(() => []),
                        this.context7Service.retrieveForAnswer(request.message).catch(() => ({
                            snippets: [],
                            sources: [],
                            fallback: true,
                        })),
                    ]);
                    for (const m of memories) {
                        subscriber.next({ type: 'knowledge', payload: { source: 'memory', content: m.memory.content } });
                    }
                    for (const n of graphNodes) {
                        subscriber.next({ type: 'knowledge', payload: { source: 'graph', content: `${n.label}: ${n.description}` } });
                    }
                    for (const s of docs.snippets) {
                        subscriber.next({ type: 'knowledge', payload: { source: 'docs', content: s } });
                    }

                    // 阶段 3：生成回答（分块推送模拟流式）
                    subscriber.next({ type: 'progress', payload: { stage: 'generating', message: '正在生成回答' } });
                    const knowledge: Array<{ source: string; content: string }> = [];
                    for (const m of memories) knowledge.push({ source: 'memory', content: m.memory.content });
                    for (const n of graphNodes) knowledge.push({ source: 'graph', content: `${n.label}: ${n.description}` });
                    for (const s of docs.snippets) knowledge.push({ source: 'docs', content: s });

                    const trust = await this.trustService.check(userId, request.message);
                    const fullAnswer = this.composeAnswer(request.message, knowledge, trust.needsConfirmation);
                    // 简单分块：按句号切分
                    const chunks = fullAnswer.match(/[^。！？.!?]+[。！？.!?]?/g) || [fullAnswer];
                    for (const chunk of chunks) {
                        subscriber.next({ type: 'answer', payload: chunk.trim() });
                    }

                    // 阶段 4：记录历史 + 进化
                    const sessionId = request.sessionId || `sess-${Date.now()}`;
                    await this.hermesService.record({
                        userId,
                        sessionId,
                        message: request.message,
                        role: 'user',
                    });
                    await this.hermesService.record({
                        userId,
                        sessionId,
                        message: fullAnswer,
                        role: 'assistant',
                        tokensUsed: Math.ceil(fullAnswer.length / 4),
                    });
                    this.evolutionService.recordOutcome({
                        input: request.message,
                        output: fullAnswer,
                        feedback: 'neutral',
                        hasError: false,
                    }).catch((err) => this.logger.warn(`进化评估失败: ${err.message}`));

                    subscriber.next({ type: 'done', payload: { sessionId, workflowTaskId: plan.taskId } });
                    subscriber.complete();
                } catch (error) {
                    this.logger.error(`流式对话失败: ${(error as Error).message}`, (error as Error).stack);
                    subscriber.next({ type: 'error', payload: { message: (error as Error).message } });
                    subscriber.complete();
                }
            })();
        });
    }

    /**
     * 简化版回答生成（基于知识拼接）
     * 生产环境应调用 LLMRouterService.chat
     */
    private composeAnswer(
        message: string,
        knowledge: Array<{ source: string; content: string }>,
        needsConfirmation: boolean,
    ): string {
        if (knowledge.length === 0) {
            return `针对「${message}」，暂未检索到相关知识。` +
                (needsConfirmation ? ' 该操作需要您确认后执行。' : '');
        }
        const knowledgeText = knowledge
            .map((k, i) => `[${i + 1}] (${k.source}) ${k.content}`)
            .join('\n');
        return `针对「${message}」，已检索到 ${knowledge.length} 条相关知识：\n\n${knowledgeText}\n\n` +
            (needsConfirmation ? '该操作需要您确认后执行。' : '如需进一步操作，请告知具体意图。');
    }
}
