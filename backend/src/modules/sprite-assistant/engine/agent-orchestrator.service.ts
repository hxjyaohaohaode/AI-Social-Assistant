import { Injectable, Logger } from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import { ToolExecutorService } from './tool-executor.service';
import { IntentRouterService } from './intent-router.service';
import {
    ToolInvocation,
    ToolResult,
    ToolContext,
    FrontendAction,
} from '../tools/types';

/**
 * Agent 编排引擎（核心）
 *
 * 设计意图（基于 LangGraph 状态机的 Agent 编排）：
 * - 意图识别 → 澄清判断 → 工具选择 → 工具执行 → 结果整合
 * - 每个节点失败时降级（不中断整体流程）
 * - 多轮对话：信息不足时返回澄清问题，不强行执行
 * - 错误降级：工具失败后由 ToolExecutorService 重试3次 + fallback 建议
 *
 * 信息时效：截至 2026-07-18
 */

export type AgentIntent = 'query' | 'generate' | 'task' | 'navigate' | 'analyze' | 'clarify' | 'chat';

export interface OrchestratorInput {
    userId: string;
    sessionId: string;
    message: string;
    attachments?: Record<string, unknown>;
    currentPage?: string;
    trustLevel: 'full' | 'partial' | 'confirm';
    userRole?: string;
    stream?: boolean;
}

export interface OrchestratorStep {
    order: number;
    name: string;
    status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
    startedAt?: string;
    finishedAt?: string;
    output?: string;
    error?: string;
}

export interface OrchestratorOutput {
    traceId: string;
    intent: AgentIntent;
    steps: OrchestratorStep[];
    invocations: ToolInvocation[];
    toolResults: Array<{ invocation: ToolInvocation; result: ToolResult }>;
    reply: string;
    frontendActions: FrontendAction[];
    needsClarification: boolean;
    clarificationQuestion?: string;
}

@Injectable()
export class AgentOrchestratorService {
    private readonly logger = new Logger(AgentOrchestratorService.name);

    constructor(
        private readonly executor: ToolExecutorService,
        private readonly router: IntentRouterService,
    ) { }

    /** 主入口：编排一次完整的 Agent 调用 */
    async run(input: OrchestratorInput): Promise<OrchestratorOutput> {
        const traceId = `trace-${uuidv4()}`;
        const steps: OrchestratorStep[] = [];
        const output: OrchestratorOutput = {
            traceId, intent: 'chat', steps, invocations: [], toolResults: [],
            reply: '', frontendActions: [], needsClarification: false,
        };
        const ctx: ToolContext = {
            userId: input.userId, sessionId: input.sessionId, userRole: input.userRole,
            trustLevel: input.trustLevel, currentPage: input.currentPage, traceId,
        };

        // 步骤1：意图识别
        await this.runStep(steps, 1, 'intent_recognition', async () => {
            output.intent = this.router.recognizeIntent(input.message);
            return `intent=${output.intent}`;
        });

        // 步骤2：澄清判断（使用 output.intent 而非返回的字符串，确保类型为 AgentIntent）
        if (output.intent === 'clarify' || this.router.needsClarification(input.message, output.intent)) {
            output.needsClarification = true;
            output.clarificationQuestion = this.router.buildClarificationQuestion(input.message, output.intent);
            output.reply = output.clarificationQuestion;
            await this.runStep(steps, 2, 'clarification', async () => 'returned clarification question');
            return output;
        }

        // 步骤3：工具选择
        await this.runStep(steps, 2, 'tool_selection', async () => {
            output.invocations = this.router.selectTools(output.intent, input.message);
            return `selected ${output.invocations.length} tools: ${output.invocations.map((i) => i.toolName).join(', ')}`;
        });

        // 步骤4：工具执行
        await this.runStep(steps, 3, 'tool_execution', async () => {
            if (output.invocations.length === 0) return 'no tools to execute';
            const results = await this.executor.executeBatch(output.invocations, ctx);
            output.toolResults = results.map((r) => ({ invocation: r.invocation, result: r.result }));
            for (const r of results) {
                if (r.result.frontendAction) output.frontendActions.push(r.result.frontendAction);
            }
            const successCount = results.filter((r) => r.result.ok).length;
            return `executed ${results.length} tools, ${successCount} succeeded`;
        });

        // 步骤5：结果整合
        await this.runStep(steps, 4, 'result_integration', async () => {
            output.reply = this.integrateResult(input, output);
            return `reply length=${output.reply.length}`;
        });

        return output;
    }

    /** 流式编排（SSE 友好）：分步骤 yield 进度，前端可实时展示状态机 */
    async *runStream(input: OrchestratorInput): AsyncGenerator<{
        type: 'step_start' | 'step_end' | 'tool_result' | 'reply_chunk' | 'frontend_action' | 'final';
        data: unknown;
    }> {
        const output = await this.run(input);
        for (const step of output.steps) {
            yield { type: 'step_start', data: { order: step.order, name: step.name } };
            yield { type: 'step_end', data: step };
        }
        for (const tr of output.toolResults) yield { type: 'tool_result', data: tr };
        for (const action of output.frontendActions) yield { type: 'frontend_action', data: action };
        const chunkSize = 20;
        for (let i = 0; i < output.reply.length; i += chunkSize) {
            yield { type: 'reply_chunk', data: output.reply.slice(i, i + chunkSize) };
        }
        yield { type: 'final', data: { traceId: output.traceId, intent: output.intent } };
    }

    /**
     * 整合工具结果 + 上下文 → 最终回复
     * - 工具成功：用工具数据回答用户问题
     * - 工具失败：提供 fallback 建议
     * - 无工具：直接走 LLM 闲聊（提示用户更具体）
     */
    private integrateResult(input: OrchestratorInput, output: OrchestratorOutput): string {
        if (output.toolResults.length === 0) {
            return `我理解你想问的是「${input.message.slice(0, 50)}」。这个问题我暂时没有对应工具，建议你直接在系统对应页面操作，或换一种具体的问题问 me（如"查询最近的选题""帮我创建一个选题"）。`;
        }
        const successResults = output.toolResults.filter((r) => r.result.ok);
        const failedResults = output.toolResults.filter((r) => !r.result.ok);
        const parts: string[] = [];

        if (successResults.length > 0) {
            parts.push('已为你完成以下操作：\n');
            for (const r of successResults) {
                const summary = this.summarizeToolResult(r.result);
                parts.push(`✓ ${r.invocation.toolName}: ${summary}`);
                if (r.result.frontendAction) {
                    const action = r.result.frontendAction;
                    parts.push(`  → 已触发前端动作: ${action.type}${action.target ? ' → ' + action.target : ''}`);
                }
            }
        }
        if (failedResults.length > 0) {
            parts.push('\n以下操作未能完成：\n');
            for (const r of failedResults) {
                parts.push(`✗ ${r.invocation.toolName}: ${r.result.error}`);
                if (r.result.fallback) parts.push(`  建议: ${r.result.fallback}`);
            }
        }
        return parts.join('\n');
    }

    /** 工具结果摘要（用于回复） */
    private summarizeToolResult(result: ToolResult): string {
        if (!result.data) return '完成';
        const data = result.data as Record<string, unknown>;
        if (typeof data.title === 'string') return `「${data.title}」`;
        if (typeof data.id === 'string') return `id=${data.id}`;
        if (Array.isArray(data.items)) return `共 ${data.items.length} 条`;
        if (typeof data.total === 'number') return `共 ${data.total} 条`;
        if (typeof data.count === 'number') return `共 ${data.count} 条`;
        return JSON.stringify(data).slice(0, 100);
    }

    /** 步骤执行器：失败降级，不中断整体流程 */
    private async runStep(
        steps: OrchestratorStep[],
        order: number,
        name: string,
        handler: () => Promise<string>,
    ): Promise<string> {
        const step: OrchestratorStep = { order, name, status: 'running', startedAt: new Date().toISOString() };
        steps.push(step);
        try {
            const outputSummary = await handler();
            step.status = 'completed';
            step.output = outputSummary;
            step.finishedAt = new Date().toISOString();
            return outputSummary;
        } catch (err) {
            step.status = 'failed';
            step.error = (err as Error).message;
            step.finishedAt = new Date().toISOString();
            this.logger.warn(`步骤 ${name} 失败: ${(err as Error).message}`);
            return '';
        }
    }
}
