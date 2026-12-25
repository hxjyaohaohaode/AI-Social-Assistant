import { NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { ToolExecutorService } from './tool-executor.service';
import { PendingExecutionService } from '../services/pending-execution.service';
import { InMemoryExecutionRepo, InMemoryRedis } from '../services/execution-state.repository-mock';
import type { PendingExecutionEntity } from '../entities/pending-execution.entity';
import { ToolRegistryService } from '../tools/tool-registry.service';
import { InteractionHistoryEntity } from '../entities/interaction-history.entity';
import type { ToolContext, ToolDefinition, ToolInvocation } from '../tools/types';

/**
 * ToolExecutorService 确认/拒绝归属校验单元测试 — Task 1.4（C-02 快速层）
 *
 * 设计意图：
 *   修复前 executeConfirmed(executionId)/rejectConfirmed(executionId, reason)
 *   未传入调用者身份，任何已认证用户拿到他人 executionId 即可触发/取消
 *   其高风险工具动作。修复后两方法均要求 actorId，经
 *   PendingExecutionService 原子校验归属。
 *
 * 覆盖场景（三态 × 入口）：
 *   1. executeConfirmed: owner 成功执行 / 非 owner 404 / 不存在 404
 *   2. rejectConfirmed:  owner 成功拒绝 / 非 owner 404 / 不存在 404
 *   3. 越权尝试不消费条目：非 owner 确认失败后 owner 仍可确认（防 DoS 消费）
 *   4. 防探测：非 owner 与不存在返回完全相同的异常（类型+消息）
 *
 * 实现说明：
 *   - 使用真实 PendingExecutionService（Task 3.5 起为持久化态，
 *     Repository/Redis 以 in-memory 行为级桩注入），registry/auditRepo 打桩
 *   - 工具 handler 固定成功，断言焦点在归属校验而非工具执行细节
 *
 * 信息时效：截至 2026-08-14
 */

const OWNER_ID = 'user-a';
const ATTACKER_ID = 'user-b';

/** 构造固定成功的测试工具定义 */
function buildToolDefinition(): ToolDefinition {
    return {
        metadata: {
            name: 'test_tool',
            description: '归属校验测试工具',
            category: 'query',
            paramsSchema: { type: 'object', properties: {} },
            returnsDescription: '测试返回',
            riskLevel: 'high',
            version: '1.0.0',
        },
        handler: async () => ({
            ok: true,
            data: { executed: true },
            durationMs: 0,
            sideEffect: false,
        }),
    };
}

/** 组装被测执行器：真实 PendingExecutionService + 打桩 registry/审计仓库 */
function buildExecutor(): { executor: ToolExecutorService; pending: PendingExecutionService } {
    const definition = buildToolDefinition();
    const registry = {
        get: jest.fn().mockReturnValue(definition),
    } as unknown as ToolRegistryService;
    const auditRepo = {
        create: jest.fn((entity: unknown) => entity),
        save: jest.fn().mockResolvedValue(undefined),
    } as unknown as Repository<InteractionHistoryEntity>;
    const pendingRepo = new InMemoryExecutionRepo<PendingExecutionEntity>();
    const pendingRedis = new InMemoryRedis();
    const pending = new PendingExecutionService(pendingRepo.asRepository(), (pendingRedis as unknown as never));
    const executor = new ToolExecutorService(registry, auditRepo, undefined, pending);
    return { executor, pending };
}

/** 注入一条 owner 的待确认条目，返回 [执行器, executionId] */
async function setupPendingEntry(): Promise<{ executor: ToolExecutorService; pending: PendingExecutionService; executionId: string }> {
    const { executor, pending } = buildExecutor();
    const context: ToolContext = {
        userId: OWNER_ID,
        sessionId: 'session-test',
        trustLevel: 'confirm',
        traceId: 'trace-test',
    };
    const invocation: ToolInvocation = { toolName: 'test_tool', params: {} };
    const executionId = await pending.enqueue(invocation, context, '高风险操作需确认');
    return { executor, pending, executionId };
}

describe('ToolExecutorService 确认/拒绝所有权校验（C-02）', () => {
    describe('executeConfirmed 三态', () => {
        it('owner 确认成功：工具真正执行', async () => {
            const { executor, executionId } = await setupPendingEntry();
            const { result, audit } = await executor.executeConfirmed(executionId, OWNER_ID);
            expect(result.ok).toBe(true);
            expect(audit.userId).toBe(OWNER_ID);
        });

        it('非 owner 确认：404 且条目不被消费，owner 仍可确认', async () => {
            const { executor, executionId } = await setupPendingEntry();
            await expect(executor.executeConfirmed(executionId, ATTACKER_ID)).rejects.toThrow(
                NotFoundException,
            );
            // 越权失败不破坏条目：owner 随后确认成功
            const { result } = await executor.executeConfirmed(executionId, OWNER_ID);
            expect(result.ok).toBe(true);
        });

        it('不存在的 executionId 确认：404', async () => {
            const { executor } = await setupPendingEntry();
            await expect(executor.executeConfirmed('nonexistent-id', OWNER_ID)).rejects.toThrow(
                NotFoundException,
            );
        });

        it('防存在性探测：同一 id"存在但无权"与"已被消费后不存在"异常完全一致', async () => {
            const { executor, executionId } = await setupPendingEntry();
            // 阶段 A：条目存在，非 owner 确认被拒
            const errorA = await captureAsyncError(executor.executeConfirmed(executionId, ATTACKER_ID));
            // 阶段 B：owner 确认消费条目后，同一 id 已不存在
            await executor.executeConfirmed(executionId, OWNER_ID);
            const errorB = await captureAsyncError(executor.executeConfirmed(executionId, OWNER_ID));
            expect(errorA).toBeInstanceOf(NotFoundException);
            expect(errorB).toBeInstanceOf(NotFoundException);
            // 两种失败对同一 id 不可区分（攻击者无法探测他人条目是否存在）
            expect(errorA.message).toBe(errorB.message);
        });
    });

    describe('rejectConfirmed 三态', () => {
        it('owner 拒绝成功：返回被拒绝工具名且条目移除', async () => {
            const { executor, pending, executionId } = await setupPendingEntry();
            const result = await executor.rejectConfirmed(executionId, OWNER_ID, '不需要');
            expect(result.executionId).toBe(executionId);
            expect(result.toolName).toBe('test_tool');
            expect(await pending.size()).toBe(0);
        });

        it('非 owner 拒绝：404 且条目不被消费，owner 仍可拒绝', async () => {
            const { executor, pending, executionId } = await setupPendingEntry();
            await expect(executor.rejectConfirmed(executionId, ATTACKER_ID, '恶意拒绝')).rejects.toThrow(
                NotFoundException,
            );
            expect(await pending.size()).toBe(1);
            const result = await executor.rejectConfirmed(executionId, OWNER_ID);
            expect(result.toolName).toBe('test_tool');
        });

        it('不存在的 executionId 拒绝：404', async () => {
            const { executor } = await setupPendingEntry();
            await expect(executor.rejectConfirmed('nonexistent-id', OWNER_ID)).rejects.toThrow(
                NotFoundException,
            );
        });
    });
});

/** 捕获被拒绝 Promise 的异常对象（不吞掉断言失败） */
async function captureAsyncError(promise: Promise<unknown>): Promise<Error> {
    try {
        await promise;
    } catch (err) {
        return err as Error;
    }
    throw new Error('预期 Promise 拒绝但被兑现');
}
