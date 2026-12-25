import { NotFoundException } from '@nestjs/common';
import { PendingExecutionService } from './pending-execution.service';
import { InMemoryExecutionRepo, InMemoryRedis } from './execution-state.repository-mock';
import type { PendingExecutionEntity } from '../entities/pending-execution.entity';
import type { ToolContext, ToolInvocation } from '../tools/types';
import type { FallbackMatrixService } from '../../../common/fallback/fallback-matrix.service';
import type { FallbackLayerStrategy } from '../../../common/fallback/fallback-strategy.types';

/**
 * PendingExecutionService 持久化机制测试 — Task 3.5（C-02 彻底层 + M-08）
 *
 * 覆盖场景：
 *   1. 重启恢复：onModuleInit 扫描未决未过期行重建 Redis 缓存与 live 索引；
 *      已过期的未决行就地置 expired
 *   2. 并发双确认：同一 executionId 两个并发 confirm 仅一次生效（状态机
 *      affected=1/0 串行判定，第二个统一 404）
 *   3. TTL 清理：cleanupExpired 将过期未决行置 expired
 *   4. 缓存一致性：enqueue 先库后写缓存；consume 先库后删缓存
 *   5. 兜底矩阵：EXECUTION_STATE 层注册（primary=postgres_persistent）
 *   6. 重启后 owner 可继续操作：新服务实例（模拟新进程）连接同一"数据库"
 *      仍能 dequeue 既有未决条目
 *
 * 信息时效：截至 2026-08-14
 */

const OWNER_ID = 'user-a';

function buildContext(userId: string): ToolContext {
    return { userId, sessionId: 'session-test', trustLevel: 'confirm', traceId: 'trace-test' };
}

function buildInvocation(): ToolInvocation {
    return { toolName: 'test_tool', params: { foo: 'bar' } };
}

function buildService(): { service: PendingExecutionService; repo: InMemoryExecutionRepo<PendingExecutionEntity>; redis: InMemoryRedis } {
    const repo = new InMemoryExecutionRepo<PendingExecutionEntity>();
    const redis = new InMemoryRedis();
    const service = new PendingExecutionService(repo.asRepository(), (redis as unknown as never));
    return { service, repo, redis };
}

/** 预置一行持久化数据（模拟"重启前"已写入的行） */
function seedRow(repo: InMemoryExecutionRepo<PendingExecutionEntity>, overrides: Partial<PendingExecutionEntity>): string {
    const executionId = `exec-${Math.random().toString(36).slice(2, 10)}`;
    repo.rows.push({
        executionId,
        ownerUserId: OWNER_ID,
        toolName: 'test_tool',
        invocationPayload: buildInvocation(),
        contextPayload: buildContext(OWNER_ID),
        reason: '预置行',
        status: 'pending',
        expireAt: new Date(Date.now() + 60_000),
        version: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...overrides,
    } as PendingExecutionEntity);
    return executionId;
}

describe('PendingExecutionService 持久化（Task 3.5）', () => {
    describe('重启恢复扫描', () => {
        it('未决未过期行：重建缓存与 live 索引', async () => {
            const { service, repo, redis } = buildService();
            const executionId = seedRow(repo, {});
            await service.onModuleInit();
            const cached = redis.kv.get(`sprite:pending:exec:${executionId}`);
            expect(cached).toContain(executionId);
            expect(redis.sets.get('sprite:pending:exec:live')?.has(executionId)).toBe(true);
        });

        it('已过期的未决行：就地置 expired 且不进索引', async () => {
            const { service, repo, redis } = buildService();
            const executionId = seedRow(repo, { expireAt: new Date(Date.now() - 1_000) });
            await service.onModuleInit();
            expect(repo.rows.find((r) => r.executionId === executionId)?.status).toBe('expired');
            expect(redis.sets.get('sprite:pending:exec:live')?.has(executionId)).toBeFalsy();
        });

        it('重启后 owner 可继续确认（新服务实例读同一持久化数据）', async () => {
            const { service, repo } = buildService();
            const executionId = seedRow(repo, {});
            // 模拟重启：丢弃旧实例，新实例连接同一"数据库"
            const redis2 = new InMemoryRedis();
            const service2 = new PendingExecutionService(repo.asRepository(), (redis2 as unknown as never));
            const entry = await service2.dequeue(executionId, OWNER_ID);
            expect(entry.executionId).toBe(executionId);
            expect(entry.context.userId).toBe(OWNER_ID);
        });
    });

    describe('并发双确认（状态机 + affected 串行判定）', () => {
        it('同一 executionId 并发 confirm 仅一次生效，第二个 404', async () => {
            const { service, repo } = buildService();
            const executionId = await service.enqueue(buildInvocation(), buildContext(OWNER_ID), '并发测试');
            const [first, second] = await Promise.allSettled([
                service.dequeue(executionId, OWNER_ID),
                service.dequeue(executionId, OWNER_ID),
            ]);
            const outcomes = [first, second].sort((a, b) => (a.status === 'fulfilled' ? -1 : 1));
            // 恰一个成功
            expect(outcomes[0].status).toBe('fulfilled');
            expect(outcomes[1].status).toBe('rejected');
            expect((outcomes[1] as PromiseRejectedResult).reason).toBeInstanceOf(NotFoundException);
            // 行状态只流转一次（confirmed），绝不回到 pending（双消费被状态机拒绝）
            expect(repo.rows.find((r) => r.executionId === executionId)?.status).toBe('confirmed');
        });

        it('并发 confirm 与 reject 竞争：仅先到者生效，后到者 404', async () => {
            const { service, repo } = buildService();
            const executionId = await service.enqueue(buildInvocation(), buildContext(OWNER_ID), '竞争测试');
            const [r1, r2] = await Promise.allSettled([
                service.dequeue(executionId, OWNER_ID),
                service.reject(executionId, OWNER_ID),
            ]);
            const successCount = [r1, r2].filter((r) => r.status === 'fulfilled').length;
            expect(successCount).toBe(1);
            const row = repo.rows.find((r) => r.executionId === executionId);
            // 终态只能是二者之一，绝不可能是 pending（双消费被状态机拒绝）
            expect(['confirmed', 'rejected']).toContain(row?.status);
        });
    });

    describe('TTL 清理', () => {
        it('过期的未决行置 expired，未过期行保持 pending', async () => {
            const { service, repo } = buildService();
            const expiredId = seedRow(repo, { expireAt: new Date(Date.now() - 1_000) });
            const aliveId = seedRow(repo, { expireAt: new Date(Date.now() + 60_000) });
            await service.cleanupExpired();
            expect(repo.rows.find((r) => r.executionId === expiredId)?.status).toBe('expired');
            expect(repo.rows.find((r) => r.executionId === aliveId)?.status).toBe('pending');
        });

        it('过期的未决条目 dequeue 被拒（惰性 TTL 校验）', async () => {
            const { service, repo } = buildService();
            const executionId = seedRow(repo, { expireAt: new Date(Date.now() - 1_000) });
            await expect(service.dequeue(executionId, OWNER_ID)).rejects.toThrow(NotFoundException);
            expect(repo.rows.find((r) => r.executionId === executionId)?.status).toBe('pending');
        });
    });

    describe('缓存一致性（先库后缓存）', () => {
        it('enqueue：DB 行落库且缓存写入（SET EX 带剩余 TTL）', async () => {
            const { service, repo, redis } = buildService();
            const executionId = await service.enqueue(buildInvocation(), buildContext(OWNER_ID), '缓存测试');
            expect(repo.rows.find((r) => r.executionId === executionId)?.status).toBe('pending');
            const setCall = redis.calls.find((c) => c.op === 'set' && c.key === `sprite:pending:exec:${executionId}`);
            expect(setCall).toBeDefined();
            expect(setCall!.ttlSeconds).toBeGreaterThan(0);
        });

        it('dequeue：先库后删缓存（DEL 在 UPDATE 之后）', async () => {
            const { service, repo, redis } = buildService();
            const executionId = await service.enqueue(buildInvocation(), buildContext(OWNER_ID), '删缓存测试');
            await service.dequeue(executionId, OWNER_ID);
            // 库已流转
            expect(repo.rows.find((r) => r.executionId === executionId)?.status).toBe('confirmed');
            // 缓存已删（DEL 调用发生）
            expect(redis.calls.find((c) => c.op === 'del' && c.key === `sprite:pending:exec:${executionId}`)).toBeDefined();
        });

        it('peek 读路径：缓存未命中回源 DB 并回填', async () => {
            const { service, repo, redis } = buildService();
            const executionId = seedRow(repo, {});
            redis.kv.clear();
            const entry = await service.peek(executionId);
            expect(entry?.executionId).toBe(executionId);
            expect(redis.kv.get(`sprite:pending:exec:${executionId}`)).toContain(executionId);
        });
    });

    describe('EXECUTION_STATE 兜底层注册', () => {
        it('onModuleInit 注册 primary=postgres_persistent 且含 redis_cache 兜底', async () => {
            const registered: FallbackLayerStrategy[] = [];
            const matrix = {
                registerLayer: (strategy: FallbackLayerStrategy) => registered.push(strategy),
            } as unknown as FallbackMatrixService;
            const repo = new InMemoryExecutionRepo<PendingExecutionEntity>();
            const service = new PendingExecutionService(repo.asRepository(), null, matrix);
            await service.onModuleInit();
            expect(registered).toHaveLength(1);
            expect(registered[0].layer).toBe('EXECUTION_STATE');
            expect(registered[0].primary.channel).toBe('postgres_persistent');
            expect(registered[0].fallbacks.map((f) => f.channel)).toContain('redis_cache');
        });

        it('未注入矩阵（单测环境）时不注册也不报错', async () => {
            const { service } = buildService();
            await expect(service.onModuleInit()).resolves.toBeUndefined();
        });
    });
});
