import { Injectable, Logger, BadRequestException, InternalServerErrorException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ToolRegistryService } from '../tools/tool-registry.service';
import { ToolInvocation, ToolResult, ToolContext, ToolAuditRecord, ToolCategory, ToolDefinition } from '../tools/types';
import { InteractionHistoryEntity } from '../entities/interaction-history.entity';
import { SpriteAssistantConfigService } from '../services/sprite-assistant-config.service';
import { PendingExecutionService } from '../services/pending-execution.service';

/** 工具执行结果（含 pending 状态） */
export interface ExecuteResult {
    result: ToolResult;
    audit: ToolAuditRecord;
    /** 当工具需用户确认时填充 */
    pending?: { executionId: string; reason: string };
}

/**
 * 工具执行器 — 参数校验 / 信任等级确认 / 工具执行（含重试）/ 审计日志。
 * 需确认时通过 PendingExecutionService 暂存（Task 3.5 起为 PostgreSQL 持久化
 * + Redis 快取，方法为异步签名），等待 confirm/reject 接口触发。
 * 信息时效：截至 2026-08-14
 */
@Injectable()
export class ToolExecutorService {
    private readonly logger = new Logger(ToolExecutorService.name);

    constructor(
        private readonly registry: ToolRegistryService,
        @InjectRepository(InteractionHistoryEntity)
        private readonly auditRepo: Repository<InteractionHistoryEntity>,
        @Optional() private readonly configService?: SpriteAssistantConfigService,
        @Optional() private readonly pendingService?: PendingExecutionService,
    ) { }

    /** 执行单个工具调用：需确认时返回 pending 状态，否则正常执行 */
    async execute(invocation: ToolInvocation, context: ToolContext): Promise<ExecuteResult> {
        const startedAt = new Date();
        const definition = this.resolveDefinition(invocation.toolName);
        this.validateParams(invocation.params, definition.metadata.paramsSchema);

        const decision = await this.checkNeedsConfirmation(definition, context);
        if (decision.required) {
            return this.handlePendingExecution(invocation, context, definition, decision.reason, startedAt);
        }

        const result = await this.executeWithRetry(definition, invocation.params, context);
        const audit = this.buildAuditRecord(invocation, context, result, definition.metadata.category, startedAt);
        await this.writeAuditLog(audit).catch((err) => this.logger.warn(`审计日志写入失败: ${(err as Error).message}`));
        return { result, audit };
    }

    /**
     * 确认执行：从待执行队列取出并真正执行（用户已显式授权，跳过 shouldConfirm）。
     * 归属校验（C-02）：dequeue 内原子校验 entry.context.userId === actorId，
     * 不匹配或不存在统一 404（防存在性探测）。
     */
    async executeConfirmed(executionId: string, actorId: string): Promise<ExecuteResult> {
        if (!this.pendingService) throw new BadRequestException('待执行服务未启用');
        PendingExecutionService.validateExecutionId(executionId);
        const entry = await this.pendingService.dequeue(executionId, actorId);
        this.logger.log(`用户确认执行：executionId=${executionId}, actorId=${actorId}, tool=${entry.invocation.toolName}`);

        const startedAt = new Date();
        const definition = this.resolveDefinition(entry.invocation.toolName);
        this.validateParams(entry.invocation.params, definition.metadata.paramsSchema);
        const result = await this.executeWithRetry(definition, entry.invocation.params, entry.context);
        const audit = this.buildAuditRecord(entry.invocation, entry.context, result, definition.metadata.category, startedAt);
        await this.writeAuditLog(audit).catch((err) => this.logger.warn(`审计日志写入失败: ${(err as Error).message}`));
        return { result, audit };
    }

    /**
     * 拒绝执行：从待执行队列移除并写入拒绝审计。
     * 归属校验（C-02）：reject 内原子校验条目属于 actorId，不匹配或不存在统一 404。
     */
    async rejectConfirmed(executionId: string, actorId: string, rejectReason?: string): Promise<{ executionId: string; toolName: string }> {
        if (!this.pendingService) throw new BadRequestException('待执行服务未启用');
        PendingExecutionService.validateExecutionId(executionId);
        const entry = await this.pendingService.reject(executionId, actorId, rejectReason);
        const rejectResult: ToolResult = {
            ok: false,
            error: `用户拒绝执行: ${rejectReason ?? '未提供原因'}`,
            durationMs: 0,
            sideEffect: false,
            fallback: '工具未执行，可在对话中重新发起请求',
        };
        const audit = this.buildAuditRecord(entry.invocation, entry.context, rejectResult, 'query', new Date());
        await this.writeAuditLog(audit).catch((err) => this.logger.warn(`拒绝审计写入失败: ${(err as Error).message}`));
        return { executionId, toolName: entry.invocation.toolName };
    }

    /** 批量执行：顺序执行，单工具 pending 或高风险失败时中断后续 */
    async executeBatch(invocations: ToolInvocation[], context: ToolContext): Promise<Array<{ invocation: ToolInvocation; result: ToolResult; audit: ToolAuditRecord; pending?: { executionId: string; reason: string } }>> {
        const results: Array<{ invocation: ToolInvocation; result: ToolResult; audit: ToolAuditRecord; pending?: { executionId: string; reason: string } }> = [];
        for (const inv of invocations) {
            try {
                const { result, audit, pending } = await this.execute(inv, context);
                results.push({ invocation: inv, result, audit, pending });
                if (pending) {
                    this.logger.log(`工具 ${inv.toolName} 进入 pending(${pending.executionId})，中断后续 ${invocations.length - results.length} 个工具`);
                    break;
                }
                if (!result.ok && this.resolveDefinition(inv.toolName).metadata.riskLevel === 'high') {
                    this.logger.warn(`高风险工具 ${inv.toolName} 失败，中断后续 ${invocations.length - results.length} 个工具`);
                    break;
                }
            } catch (err) {
                const fallbackResult: ToolResult = {
                    ok: false,
                    error: `工具执行异常: ${(err as Error).message}`,
                    durationMs: 0,
                    sideEffect: false,
                    fallback: '跳过该工具，继续执行后续工具',
                };
                const audit = this.buildAuditRecord(inv, context, fallbackResult, 'query', new Date());
                results.push({ invocation: inv, result: fallbackResult, audit });
            }
        }
        return results;
    }

    // ====== 内部方法 ======

    private resolveDefinition(name: string): ToolDefinition {
        const def = this.registry.get(name);
        if (!def) throw new BadRequestException(`工具不存在: ${name}`);
        return def;
    }

    private validateParams(params: Record<string, unknown>, schema: { required?: string[]; properties?: Record<string, { type?: string }> }): void {
        const required = schema.required || [];
        for (const key of required) {
            if (params[key] === undefined || params[key] === null || params[key] === '') {
                throw new BadRequestException(`参数 ${key} 必填`);
            }
        }
        if (schema.properties) {
            for (const [key, value] of Object.entries(params)) {
                const propSchema = schema.properties[key];
                if (!propSchema || !propSchema.type || value === undefined || value === null) continue;
                this.assertType(key, value, propSchema.type);
            }
        }
    }

    private assertType(key: string, value: unknown, expected: string): void {
        const actual = Array.isArray(value) ? 'array' : typeof value;
        const matches = actual === expected || (expected === 'integer' && actual === 'number') || (expected === 'number' && actual === 'number');
        if (!matches) throw new BadRequestException(`参数 ${key} 类型错误：期望 ${expected}，实际 ${actual}`);
    }

    /**
     * 信任等级确认检查（三级信任策略）
     * 优先级：高风险兜底 > 持久化配置（SpriteAssistantConfigService）> ToolContext.trustLevel 降级
     */
    private async checkNeedsConfirmation(def: ToolDefinition, ctx: ToolContext): Promise<{ required: boolean; reason: string }> {
        // 1. 高风险工具永远需确认
        if (def.metadata.riskLevel === 'high') {
            return { required: true, reason: `工具 ${def.metadata.name} 为高风险操作，必须确认` };
        }
        // 2. 优先使用持久化配置
        if (this.configService) {
            try {
                const should = await this.configService.shouldConfirm(ctx.userId, def.metadata.name);
                return should
                    ? { required: true, reason: `用户配置要求确认操作: ${def.metadata.name}` }
                    : { required: false, reason: '' };
            } catch (err) {
                this.logger.warn(`配置服务查询失败，降级到 trustLevel 判定: ${(err as Error).message}`);
            }
        }
        // 3. 降级：基于 ToolContext.trustLevel 判定（此处 riskLevel 已非 'high'，由步骤1拦截）
        if (ctx.trustLevel === 'full') return { required: false, reason: '' };
        const { riskLevel, category, requiresConfirmation } = def.metadata;
        const needsConfirm = (ctx.trustLevel === 'partial' && riskLevel === 'medium' && category === 'task')
            || (ctx.trustLevel === 'confirm' && (category === 'task' || category === 'generate') && requiresConfirmation);
        return needsConfirm
            ? { required: true, reason: `trustLevel=${ctx.trustLevel} 要求确认工具 ${def.metadata.name}` }
            : { required: false, reason: '' };
    }

    /** 处理需确认的工具调用：入队 + 写入 pending 审计 + 返回 pending 状态 */
    private async handlePendingExecution(invocation: ToolInvocation, context: ToolContext, definition: ToolDefinition, reason: string, startedAt: Date): Promise<ExecuteResult> {
        if (!this.pendingService) {
            // fail-closed（2026-08-23 P2）：确认队列服务不可用时禁止降级为直接执行——
            // 该路径会绕过用户确认链路直接执行高风险工具。抛 500 终止执行，
            // 由部署层保证 PendingExecutionService 始终可用（模块内已固定注册）
            this.logger.error(
                `PendingExecutionService 未注入，拒绝执行需确认工具 ${invocation.toolName}（fail-closed）`,
            );
            throw new InternalServerErrorException('确认队列服务不可用，已拒绝执行需要确认的操作');
        }
        const executionId = await this.pendingService.enqueue(invocation, context, reason);
        const pendingResult: ToolResult = {
            ok: false,
            error: 'pending_confirmation',
            durationMs: Date.now() - startedAt.getTime(),
            sideEffect: false,
            fallback: '等待用户确认后执行',
            data: { executionId, reason, toolName: invocation.toolName },
        };
        const audit = this.buildAuditRecord(invocation, context, pendingResult, definition.metadata.category, startedAt);
        await this.writeAuditLog(audit).catch((err) => this.logger.warn(`pending 审计写入失败: ${(err as Error).message}`));
        this.logger.log(`工具 ${invocation.toolName} 进入 pending：executionId=${executionId}, reason=${reason}`);
        return { result: pendingResult, audit, pending: { executionId, reason } };
    }

    private async executeWithRetry(def: ToolDefinition, params: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
        const maxRetries = def.metadata.maxRetries ?? 3;
        const start = Date.now();
        let lastError: string = '';
        for (let attempt = 0; attempt <= maxRetries; attempt++) {
            try {
                const result = await def.handler(params, ctx);
                if (result.ok) return result;
                lastError = result.error || 'unknown error';
                if (attempt < maxRetries && this.isRetryable(lastError)) {
                    await this.delay(Math.pow(2, attempt) * 200);
                    continue;
                }
                return result;
            } catch (err) {
                lastError = (err as Error).message;
                if (attempt < maxRetries) {
                    await this.delay(Math.pow(2, attempt) * 200);
                    continue;
                }
                return {
                    ok: false,
                    error: `工具执行失败（重试 ${maxRetries} 次后仍失败）: ${lastError}`,
                    durationMs: Date.now() - start,
                    sideEffect: false,
                    fallback: '建议检查参数或前往对应页面手动操作',
                };
            }
        }
        return { ok: false, error: lastError, durationMs: Date.now() - start, sideEffect: false };
    }

    private isRetryable(error: string): boolean {
        const nonRetryable = ['参数', '必填', '不存在', '权限', 'Forbidden', 'BadRequest'];
        return !nonRetryable.some((kw) => error.includes(kw));
    }

    private delay(ms: number): Promise<void> {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    private buildAuditRecord(invocation: ToolInvocation, ctx: ToolContext, result: ToolResult, category: ToolCategory, startedAt: Date): ToolAuditRecord {
        return {
            traceId: ctx.traceId,
            userId: ctx.userId,
            sessionId: ctx.sessionId,
            toolName: invocation.toolName,
            category,
            params: invocation.params,
            result,
            reasoning: invocation.reasoning,
            startedAt: startedAt.toISOString(),
            finishedAt: new Date().toISOString(),
            success: result.ok,
        };
    }

    private async writeAuditLog(audit: ToolAuditRecord): Promise<void> {
        const entity = this.auditRepo.create({
            userId: audit.userId,
            sessionId: audit.sessionId,
            actionType: this.categoryToActionType(audit.category),
            input: JSON.stringify({ toolName: audit.toolName, params: audit.params, reasoning: audit.reasoning }),
            output: JSON.stringify({ ok: audit.result.ok, data: audit.result.data, error: audit.result.error, fallback: audit.result.fallback }),
            metadata: {
                traceId: audit.traceId,
                toolName: audit.toolName,
                category: audit.category,
                durationMs: audit.result.durationMs,
                sideEffect: audit.result.sideEffect,
                success: audit.success,
            },
            durationMs: audit.result.durationMs,
        });
        await this.auditRepo.save(entity);
    }

    private categoryToActionType(category: ToolCategory): 'query' | 'create' | 'operate' | 'analyze' {
        switch (category) {
            case 'query': return 'query';
            case 'generate': return 'create';
            case 'task': return 'operate';
            case 'navigate': return 'operate';
            default: return 'query';
        }
    }
}
