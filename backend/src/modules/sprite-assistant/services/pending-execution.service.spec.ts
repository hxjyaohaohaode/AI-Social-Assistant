import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PendingExecutionService } from './pending-execution.service';
import { InMemoryExecutionRepo, InMemoryRedis } from './execution-state.repository-mock';
import type { PendingExecutionEntity } from '../entities/pending-execution.entity';
import type { ToolContext, ToolInvocation } from '../tools/types';

/**
 * PendingExecutionService 归属校验单元测试 — Task 1.4（C-02 快速层）
 * Task 3.5 适配持久化存储：mock Repository（in-memory 行为级模拟）+ mock Redis，
 * 原 Task 1.4 全部用例语义保持不删减；新增持久化/并发/恢复/TTL 用例见
 * pending-execution-persistence.spec.ts。
 *
 * 设计意图：
 *   修复前 dequeue/reject 仅按 executionId 取出删除，不比较调用者，
 *   拿到他人 executionId 即可确认/拒绝其高风险动作（IDOR）。
 *   修复后全部入口增加 actorId，归属校验下沉为 DB 复合条件原子 UPDATE。
 *
 * 覆盖场景（三态 × 入口）：
 *   1. dequeue: owner 成功取出 / 非 owner 404 / 不存在 404
 *   2. reject:  owner 成功拒绝 / 非 owner 404 / 不存在 404
 *   3. remove:  owner 成功移除 / 非 owner 404
 *   4. 防探测：非 owner 与不存在两种失败抛出的异常完全一致（类型+消息）
 *   5. 原子性：非 owner 的失败尝试不消费、不破坏他人条目
 *   6. WHERE 复合条件：消费类写操作的 DB 条件必须含 owner_user_id（C-01 口径）
 *
 * 信息时效：截至 2026-08-14
 */

const OWNER_ID = 'user-a';

/** 构造指定用户的工具上下文（归属校验依据为 context.userId） */
function buildContext(userId: string): ToolContext {
    return {
        userId,
        sessionId: 'session-test',
        trustLevel: 'confirm',
        traceId: 'trace-test',
    };
}

/** 构造最小工具调用请求 */
function buildInvocation(): ToolInvocation {
    return { toolName: 'test_tool', params: { foo: 'bar' } };
}

/** 组装被测服务：in-memory Repository 桩 + Redis 桩 */
function buildService(): { service: PendingExecutionService; repo: InMemoryExecutionRepo<PendingExecutionEntity>; redis: InMemoryRedis } {
    const repo = new InMemoryExecutionRepo<PendingExecutionEntity>();
    const redis = new InMemoryRedis();
    const service = new PendingExecutionService(repo.asRepository(), (redis as unknown as never));
    return { service, repo, redis };
}

/** 新建服务并注入一条 user-a 的待确认条目，返回 [服务, executionId] */
async function setupWithEntry(): Promise<[PendingExecutionService, string]> {
    const { service } = buildService();
    const executionId = await service.enqueue(
        buildInvocation(),
        buildContext(OWNER_ID),
        '高风险操作需确认',
    );
    return [service, executionId];
}


// ============ Task 6.1.1 补充：peek 读路径（缓存回源/降级快照）与 ID 校验 ============

describe('PendingExecutionService peek 读路径与 ID 校验（Task 6.1.1）', () => {
    /** 构造带 JSON 缓存桩的服务（InMemoryRedis 无 getJson/setJson，peek 读路径需专用桩） */
    function buildWithCache(): {
        service: PendingExecutionService;
        repo: InMemoryExecutionRepo<PendingExecutionEntity>;
        redis: { get: jest.Mock; set: jest.Mock };
    } {
        const repo = new InMemoryExecutionRepo<PendingExecutionEntity>();
        // 构造第二参是 Redis 客户端（service 内部包装为 ExecutionStateCache）：get/set 即可
        const redis = { get: jest.fn().mockResolvedValue(null), set: jest.fn().mockResolvedValue('OK') };
        const service = new PendingExecutionService(repo.asRepository(), redis as unknown as never);
        return { service, repo, redis };
    }

    it('缓存未命中 → 回源 DB pending 行并回填缓存（redis.set）', async () => {
        const { service, redis } = buildWithCache();
        const executionId = await service.enqueue(buildInvocation(), buildContext(OWNER_ID), '高风险');
        const entry = await service.peek(executionId);
        expect(entry?.executionId).toBe(executionId);
        // enqueue 本身也写缓存（1 次）+ peek 回填（1 次）
        expect(redis.set.mock.calls.some((c) => String(c[1]).includes(executionId))).toBe(true);
    });

    it('不存在或已消费 → null（不回填缓存）', async () => {
        const { service, redis } = buildWithCache();
        await expect(service.peek('ghost-id')).resolves.toBeNull();
        expect(redis.set).not.toHaveBeenCalled();
    });

    it('缓存命中且未过期 → 直接返回，不触达 DB', async () => {
        const { service, repo, redis } = buildWithCache();
        const fresh = { executionId: 'e-cache', expireAt: Date.now() + 60_000 };
        redis.get.mockResolvedValue(JSON.stringify(fresh));
        const findOneSpy = jest.spyOn(repo, 'findOne');
        await expect(service.peek('e-cache')).resolves.toEqual(fresh);
        expect(findOneSpy).not.toHaveBeenCalled();
    });

    it('DB 故障 + Redis 快照可用（兜底矩阵降级路径）→ 返回快照值', async () => {
        const repo = new InMemoryExecutionRepo<PendingExecutionEntity>();
        const snapshot = { executionId: 'e-snap', expireAt: Date.now() + 60_000 };
        // 第一次 get（peek 开头）未命中；fallback 内第二次返回可用快照 JSON
        const redis = {
            get: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(JSON.stringify(snapshot)),
            set: jest.fn(),
        };
        const matrix = {
            executeWithFallback: async (
                _layer: unknown,
                primary: () => Promise<unknown>,
                fallbacks: Array<() => Promise<unknown>>,
            ): Promise<{ success: boolean; value?: unknown }> => {
                try {
                    return { success: true, value: await primary() };
                } catch {
                    try {
                        return { success: true, value: await fallbacks[0]() };
                    } catch {
                        return { success: false };
                    }
                }
            },
        };
        const service = new PendingExecutionService(
            repo.asRepository(),
            redis as unknown as never,
            matrix as unknown as never,
        );
        jest.spyOn(repo, 'findOne').mockRejectedValue(new Error('db down'));
        await expect(service.peek('e-snap')).resolves.toEqual(snapshot);
    });

    it('DB 故障 + 快照亦不可用 → 视为失败返回 null（禁止假成功）', async () => {
        const repo = new InMemoryExecutionRepo<PendingExecutionEntity>();
        const redis = { get: jest.fn().mockResolvedValue(null), set: jest.fn() };
        const matrix = {
            executeWithFallback: async (
                _layer: unknown,
                primary: () => Promise<unknown>,
                fallbacks: Array<() => Promise<unknown>>,
            ): Promise<{ success: boolean; value?: unknown }> => {
                try {
                    return { success: true, value: await primary() };
                } catch {
                    try {
                        return { success: true, value: await fallbacks[0]() };
                    } catch {
                        return { success: false };
                    }
                }
            },
        };
        const service = new PendingExecutionService(
            repo.asRepository(),
            redis as unknown as never,
            matrix as unknown as never,
        );
        jest.spyOn(repo, 'findOne').mockRejectedValue(new Error('db down'));
        await expect(service.peek('e-missing')).resolves.toBeNull();
    });

    it('validateExecutionId：空串/纯空白 → BadRequest；合法 ID 放行', () => {
        expect(() => PendingExecutionService.validateExecutionId('')).toThrow(BadRequestException);
        expect(() => PendingExecutionService.validateExecutionId('   ')).toThrow(BadRequestException);
        expect(() => PendingExecutionService.validateExecutionId('exec-1')).not.toThrow();
    });
});

describe('PendingExecutionService 所有权校验（C-02）', () => {

    describe('dequeue 三态', () => {
        it('owner 取出成功：返回条目且从队列移除', async () => {
            const [service, executionId] = await setupWithEntry();
            const entry = await service.dequeue(executionId, OWNER_ID);
            expect(entry.context.userId).toBe(OWNER_ID);
            expect(entry.invocation.toolName).toBe('test_tool');
            expect(await service.size()).toBe(0);
        });

        it('非 owner 取出：抛 NotFoundException 且条目不被消费', async () => {
            const [service, executionId] = await setupWithEntry();
            await expect(service.dequeue(executionId, 'user-b')).rejects.toThrow(NotFoundException);
            // 原子性：失败的越权尝试不破坏条目，owner 仍可取出
            const entry = await service.dequeue(executionId, OWNER_ID);
            expect(entry.context.userId).toBe(OWNER_ID);
        });

        it('不存在的 executionId：抛 NotFoundException', async () => {
            const { service } = buildService();
            await expect(service.dequeue('00000000-0000-0000-0000-000000000000', OWNER_ID)).rejects.toThrow(
                NotFoundException,
            );
        });

        it('防存在性探测：同一 id"存在但无权"与"已被消费后不存在"异常完全一致', async () => {
            const [service, executionId] = await setupWithEntry();
            // 阶段 A：条目存在，非 owner 访问被拒
            const errorA = await captureAsyncError(service.dequeue(executionId, 'user-b'));
            // 阶段 B：owner 消费条目后，同一 id 已不存在（status 已离开 pending）
            await service.dequeue(executionId, OWNER_ID);
            const errorB = await captureAsyncError(service.dequeue(executionId, OWNER_ID));
            expect(errorA).toBeInstanceOf(NotFoundException);
            expect(errorB).toBeInstanceOf(NotFoundException);
            // 两种失败对同一 id 不可区分（攻击者无法探测他人条目是否存在）
            expect(errorA.message).toBe(errorB.message);
        });

        it('WHERE 复合条件：消费写操作的 DB 条件含 owner_user_id 与 status（C-01 口径）', async () => {
            const { service, repo, executionId } = await (async () => {
                const built = buildService();
                const id = await built.service.enqueue(buildInvocation(), buildContext(OWNER_ID), '原因');
                return { service: built.service, repo: built.repo, executionId: id };
            })();
            await service.dequeue(executionId, OWNER_ID);
            const call = repo.updateCalls.find((c) => (c.where as { executionId?: string }).executionId === executionId);
            expect(call).toBeDefined();
            expect((call!.where as Record<string, unknown>).owner_user_id ?? call!.where.ownerUserId).toBeDefined();
            expect(call!.where.status).toBe('pending');
            expect(call!.set?.status).toBe('confirmed');
        });
    });

    describe('reject 三态', () => {
        it('owner 拒绝成功：返回被拒绝条目且队列清空', async () => {
            const [service, executionId] = await setupWithEntry();
            const entry = await service.reject(executionId, OWNER_ID, '不需要');
            expect(entry.invocation.toolName).toBe('test_tool');
            expect(await service.size()).toBe(0);
        });

        it('非 owner 拒绝：抛 NotFoundException 且条目不被消费', async () => {
            const [service, executionId] = await setupWithEntry();
            await expect(service.reject(executionId, 'user-b', '恶意拒绝')).rejects.toThrow(NotFoundException);
            expect(await service.size()).toBe(1);
            // owner 仍可正常拒绝
            expect((await service.reject(executionId, OWNER_ID)).context.userId).toBe(OWNER_ID);
        });

        it('不存在的 executionId 拒绝：抛 NotFoundException', async () => {
            const { service } = buildService();
            await expect(service.reject('nonexistent-id', OWNER_ID)).rejects.toThrow(NotFoundException);
        });
    });

    describe('remove 三态', () => {
        it('owner 移除成功', async () => {
            const [service, executionId] = await setupWithEntry();
            const entry = await service.remove(executionId, OWNER_ID);
            expect(entry.context.userId).toBe(OWNER_ID);
            expect(await service.size()).toBe(0);
        });

        it('非 owner 移除：抛 NotFoundException 且条目不被消费', async () => {
            const [service, executionId] = await setupWithEntry();
            await expect(service.remove(executionId, 'user-b')).rejects.toThrow(NotFoundException);
            expect(await service.size()).toBe(1);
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