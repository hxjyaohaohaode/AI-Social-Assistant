import { NotFoundException } from '@nestjs/common';
import { WorkflowOrchestratorService } from './workflow-orchestrator.service';
import { workflowCacheKey } from './execution-state.cache';
import { InMemoryExecutionRepo, InMemoryRedis } from './execution-state.repository-mock';
import type { WorkflowExecutionEntity } from '../entities/workflow-execution.entity';
import type { AgentNode, WorkflowGraph } from '../workflow-types';

/**
 * WorkflowOrchestratorService 所有权校验单元测试 — Task 1.4（C-02 快速层）
 * Task 3.5 适配持久化存储：mock Repository（in-memory 行为级模拟）+ mock Redis，
 * 原 Task 1.4 全部用例语义保持不删减；新增持久化/乐观锁/恢复用例见
 * workflow-orchestrator-persistence.spec.ts。
 *
 * 设计意图：
 *   修复前 executeWorkflow 未接收用户身份、WorkflowExecution 无 owner 字段，
 *   get/retry/fallback 仅凭 executionId 即可操作任意用户的执行实例（IDOR）。
 *   修复后 executeWorkflow 必传 ownerId 落入 owner 字段，三个操作入口
 *   以 DB 复合条件原子校验 owner === actorId，不匹配或不存在统一 404。
 *
 * 覆盖场景（三态 × 入口 + owner 记录）：
 *   1. executeWorkflow: 执行实例记录 owner
 *   2. getExecution:  owner 成功 / 非 owner 404 / 不存在 404
 *   3. retryNode:     owner 成功 / 非 owner 404 / 不存在 404
 *   4. fallbackNode:  owner 成功 / 非 owner 404 / 不存在 404
 *   5. 防探测：非 owner 与不存在返回完全相同的异常（类型+消息）
 *   6. 持久化往返：getExecution 从 DB 行还原（重启后仍可读）
 *
 * 实现说明：
 *   - 单节点图（nextNodeIds 为空）消除分支随机性；节点执行为服务内置
 *     模拟实现（含 5% 随机失败），故断言聚焦归属与异常，不断言节点成败
 *   - 每个用例独立组装 mock 仓库，避免行状态串扰
 *
 * 信息时效：截至 2026-08-14
 */

const OWNER_ID = 'user-a';
const ATTACKER_ID = 'user-b';

/** 构造单节点工作流图（无后继节点，fallback 后直接完结） */
function buildSingleNodeGraph(): WorkflowGraph {
    const node: AgentNode = {
        id: 'node-1',
        name: '测试节点',
        role: 'orchestrator',
        systemPrompt: '测试',
        inputs: ['task'],
        outputs: ['result'],
        nextNodeIds: [],
        maxRetries: 1,
        fallbackStrategy: 'simplify',
    };
    return {
        id: 'test-graph',
        name: '测试图',
        nodes: [node],
        edges: [],
        startNodeId: 'node-1',
        endNodeId: 'node-1',
    };
}

/** 组装被测服务：in-memory Repository 桩 + Redis 桩 */
function buildService(): { service: WorkflowOrchestratorService; repo: InMemoryExecutionRepo<WorkflowExecutionEntity>; redis: InMemoryRedis } {
    const repo = new InMemoryExecutionRepo<WorkflowExecutionEntity>();
    const redis = new InMemoryRedis();
    const service = new WorkflowOrchestratorService(repo.asRepository(), (redis as unknown as never));
    return { service, repo, redis };
}

/** 新建服务并以 OWNER_ID 执行一次工作流，返回 [服务, executionId] */
async function setupExecution(): Promise<[WorkflowOrchestratorService, string]> {
    const { service } = buildService();
    const execution = await service.executeWorkflow(buildSingleNodeGraph(), '测试任务', OWNER_ID);
    return [service, execution.id];
}


// ============ Task 6.1.1 补充：fallbackNode 四策略 / 节点校验 / decomposeTask 模板路由 ============

describe('WorkflowOrchestratorService 策略分支与任务分解（Task 6.1.1）', () => {
    it('fallbackNode switch_model：节点标记 completed 且 output 标记切换备用模型', async () => {
        const [service, executionId] = await setupExecution();
        const execution = await service.fallbackNode(executionId, 'node-1', 'switch_model', OWNER_ID);
        expect(execution.nodeStatuses['node-1']).toBe('completed');
        expect(execution.results['node-1'].output).toMatchObject({ switchedModel: true });
    });

    it('fallbackNode skip：节点标记 skipped', async () => {
        const [service, executionId] = await setupExecution();
        const execution = await service.fallbackNode(executionId, 'node-1', 'skip', OWNER_ID);
        expect(execution.nodeStatuses['node-1']).toBe('skipped');
        expect(execution.results['node-1'].status).toBe('skipped');
    });

    it('fallbackNode abort：整个执行标记 failed 且携带中止信息', async () => {
        const [service, executionId] = await setupExecution();
        const execution = await service.fallbackNode(executionId, 'node-1', 'abort', OWNER_ID);
        expect(execution.status).toBe('failed');
        expect(execution.errorMessage).toContain('执行中止');
    });

    it('fallbackNode 节点不存在 → Error（区别于执行不存在的 404）', async () => {
        const [service, executionId] = await setupExecution();
        await expect(
            service.fallbackNode(executionId, 'node-x', 'simplify', OWNER_ID),
        ).rejects.toThrow('节点不存在: node-x');
    });

    it('retryNode 节点不存在 → Error', async () => {
        const [service, executionId] = await setupExecution();
        await expect(service.retryNode(executionId, 'node-x', OWNER_ID)).rejects.toThrow(
            '节点不存在: node-x',
        );
    });

    it('decomposeTask：创作类关键词 → content_creation 模板；无后继节点不再递归', async () => {
        const { service } = buildService();
        const decomposition = await service.decomposeTask('帮我写一篇短视频脚本');
        expect(decomposition.nodes.length).toBeGreaterThan(0);
        expect(decomposition.reasoning).toContain('模板');
    });

    it('decomposeTask：数据分析关键词 → data_analysis 模板', async () => {
        const { service } = buildService();
        const decomposition = await service.decomposeTask('统计上周的数据报表与趋势');
        expect(decomposition.reasoning).toContain('模板');
    });

    it('decomposeTask：客服类任务 → customer_response 模板', async () => {
        const { service } = buildService();
        const decomposition = await service.decomposeTask('自动回复用户消息');
        expect(decomposition.reasoning).toContain('模板');
    });

    it('decomposeTask：无任何关键词命中 → 默认路由 content_creation 模板（matchTemplate 兜底）', async () => {
        const { service } = buildService();
        const decomposition = await service.decomposeTask('zzz###');
        // matchTemplate 无命中时返回 content_creation（默认模板），不走单节点兜底
        expect(decomposition.nodes.length).toBeGreaterThan(1);
        expect(decomposition.reasoning).toContain('模板');
    });
});


// ============ Task 6.1.1 补充（续）：节点执行重试 / 自动回退 / 多节点推进 ============

describe('WorkflowOrchestratorService 节点重试与自动回退（Task 6.1.1）', () => {
    /** 构造可控失败的被测服务（mock 私有 simulate/sleep，消除 5% 随机性与真实延迟） */
    function buildControllable(failNodeIds: string[]): {
        service: WorkflowOrchestratorService;
    } {
        const { service } = buildService();
        jest
            .spyOn(
                service as unknown as {
                    simulateNodeExecution: (
                        node: { id: string },
                        state: Record<string, unknown>,
                    ) => Promise<Record<string, unknown>>;
                },
                'simulateNodeExecution',
            )
            .mockImplementation(async (node) => {
                if (failNodeIds.includes(node.id)) {
                    throw new Error('模拟节点执行失败(受控)');
                }
                return { ok: true };
            });
        jest
            .spyOn(
                service as unknown as { sleep: (ms: number) => Promise<void> },
                'sleep',
            )
            .mockResolvedValue(undefined);
        return { service };
    }

    it('节点恒败 + maxRetries=1 + skip 策略 → 节点 skipped，工作流仍完成', async () => {
        const graph = buildSingleNodeGraph();
        graph.nodes[0].fallbackStrategy = 'skip'; // 默认为 simplify，此处显式 skip
        const { service } = buildControllable(['node-1']);
        const execution = await service.executeWorkflow(graph, '任务', OWNER_ID);
        expect(execution.nodeStatuses['node-1']).toBe('skipped');
        expect(execution.status).toBe('completed');
    });

    it('节点恒败 + simplify 策略 → 降级完成且 output 标注 degraded', async () => {
        const graph = buildSingleNodeGraph();
        graph.nodes[0].fallbackStrategy = 'simplify';
        const { service } = buildControllable(['node-1']);
        const execution = await service.executeWorkflow(graph, '任务', OWNER_ID);
        expect(execution.nodeStatuses['node-1']).toBe('completed');
        expect(execution.results['node-1'].output).toMatchObject({ degraded: true, strategy: 'simplify' });
    });

    it('节点恒败 + abort 策略 → 工作流整体 failed', async () => {
        const graph = buildSingleNodeGraph();
        graph.nodes[0].fallbackStrategy = 'abort';
        graph.nodes[0].maxRetries = 1;
        const { service } = buildControllable(['node-1']);
        const execution = await service.executeWorkflow(graph, '任务', OWNER_ID);
        expect(execution.nodeStatuses['node-1']).toBe('failed');
        expect(execution.status).toBe('failed');
    });

    it('节点恒败 + maxRetries=3 → 重试 3 次后才回退（retries=3）', async () => {
        const graph = buildSingleNodeGraph();
        graph.nodes[0].maxRetries = 3; // 默认 1，显式 3 验证退避重试链
        const { service } = buildControllable(['node-1']);
        const execution = await service.executeWorkflow(graph, '任务', OWNER_ID);
        expect(execution.results['node-1'].retries).toBe(3);
        // buildSingleNodeGraph 默认 simplify → 重试耗尽后降级完成
        expect(execution.nodeStatuses['node-1']).toBe('completed');
    });

    it('双节点图：首节点失败回退后继续推进后继节点（nextNodeIds 分支）', async () => {
        const first: AgentNode = {
            id: 'n-a',
            name: '前置',
            role: 'analyst',
            systemPrompt: 'p',
            inputs: ['task'],
            outputs: ['result'],
            nextNodeIds: ['n-b'],
            maxRetries: 1,
            fallbackStrategy: 'skip',
        };
        const second: AgentNode = {
            id: 'n-b',
            name: '后继',
            role: 'orchestrator',
            systemPrompt: 'p',
            inputs: ['result'],
            outputs: ['final'],
            nextNodeIds: [],
            maxRetries: 1,
            fallbackStrategy: 'simplify',
        };
        const graph: WorkflowGraph = {
            id: 'two-node',
            name: '两节点图',
            nodes: [first, second],
            edges: [],
            startNodeId: 'n-a',
            endNodeId: 'n-b',
        };
        const { service } = buildControllable(['n-a']);
        const execution = await service.executeWorkflow(graph, '任务', OWNER_ID);
        expect(execution.nodeStatuses['n-a']).toBe('skipped');
        expect(execution.nodeStatuses['n-b']).toBe('completed');
        expect(execution.status).toBe('completed');
    });
});


// ============ Task 6.1.1 补充（终）：loadOwnedExecution 缓存命中/篡改分支 ============

describe('WorkflowOrchestratorService 读路径缓存分支（Task 6.1.1）', () => {
    it('Redis 命中且 owner 匹配 → 直接返回缓存实例（不触达 DB）', async () => {
        const { service, repo, redis } = buildService();
        const execution = await service.executeWorkflow(buildSingleNodeGraph(), '任务', OWNER_ID);
        // 手动预置缓存（模拟恢复扫描写入的快照）
        await redis.set(
            workflowCacheKey(execution.id),
            JSON.stringify({ execution, version: 99 }),
        );
        const findOneSpy = jest.spyOn(repo, 'findOne');
        const loaded = await service.getExecution(execution.id, OWNER_ID);
        expect(loaded.id).toBe(execution.id);
        expect(findOneSpy).not.toHaveBeenCalled();
    });

    it('Redis 缓存被篡改（owner 不匹配）→ 忽略缓存回源 DB，非 owner 统一 404', async () => {
        const { service, redis } = buildService();
        const execution = await service.executeWorkflow(buildSingleNodeGraph(), '任务', OWNER_ID);
        await redis.set(
            workflowCacheKey(execution.id),
            JSON.stringify({ execution, version: 1 }),
        );
        await expect(service.getExecution(execution.id, ATTACKER_ID)).rejects.toThrow(
            NotFoundException,
        );
    });

    it('Redis 缓存损坏（非 JSON）→ fail-open 回源 DB 正常返回', async () => {
        const { service, redis } = buildService();
        const execution = await service.executeWorkflow(buildSingleNodeGraph(), '任务', OWNER_ID);
        await redis.set(workflowCacheKey(execution.id), '{broken-json');
        await expect(service.getExecution(execution.id, OWNER_ID)).resolves.toMatchObject({
            id: execution.id,
        });
    });
});

describe('WorkflowOrchestratorService 所有权校验（C-02）', () => {



    it('executeWorkflow 记录 owner 字段', async () => {
        const { service } = buildService();
        const execution = await service.executeWorkflow(buildSingleNodeGraph(), '任务', OWNER_ID);
        expect(execution.owner).toBe(OWNER_ID);
    });

    it('executeWorkflow 持久化落库：DB 行含 owner_user_id 与执行快照', async () => {
        const { service, repo } = buildService();
        const execution = await service.executeWorkflow(buildSingleNodeGraph(), '任务', OWNER_ID);
        const row = repo.rows.find((r) => r.executionId === execution.id);
        expect(row).toBeDefined();
        expect(row!.ownerUserId).toBe(OWNER_ID);
        expect(row!.graph.id).toBe('test-graph');
    });

    describe('getExecution 三态', () => {
        it('owner 查询成功：返回执行实例', async () => {
            const [service, executionId] = await setupExecution();
            const execution = await service.getExecution(executionId, OWNER_ID);
            expect(execution.id).toBe(executionId);
            expect(execution.owner).toBe(OWNER_ID);
        });

        it('非 owner 查询：抛 NotFoundException', async () => {
            const [service, executionId] = await setupExecution();
            await expect(service.getExecution(executionId, ATTACKER_ID)).rejects.toThrow(NotFoundException);
        });

        it('不存在的 executionId 查询：抛 NotFoundException', async () => {
            const { service } = buildService();
            await expect(service.getExecution('nonexistent-id', OWNER_ID)).rejects.toThrow(NotFoundException);
        });

        it('防存在性探测：两种失败路径返回统一句式（仅 id 回显不同）', async () => {
            const [service, executionId] = await setupExecution();
            const notOwnerError = await captureAsyncError(service.getExecution(executionId, ATTACKER_ID));
            const notFoundError = await captureAsyncError(service.getExecution('nonexistent-id', OWNER_ID));
            expect(notOwnerError).toBeInstanceOf(NotFoundException);
            expect(notFoundError).toBeInstanceOf(NotFoundException);
            // 两种失败均为同一句式"执行实例 <id> 不存在或无权访问"，
            // 除调用者自己传入的 id 回显外无任何可区分信息
            const unifiedPattern = /^执行实例 .+ 不存在或无权访问$/;
            expect(notOwnerError.message).toMatch(unifiedPattern);
            expect(notFoundError.message).toMatch(unifiedPattern);
        });
    });

    describe('retryNode 三态', () => {
        it('owner 重试成功：返回执行实例', async () => {
            const [service, executionId] = await setupExecution();
            const execution = await service.retryNode(executionId, 'node-1', OWNER_ID);
            expect(execution.id).toBe(executionId);
            expect(execution.owner).toBe(OWNER_ID);
        });

        it('非 owner 重试：抛 NotFoundException', async () => {
            const [service, executionId] = await setupExecution();
            await expect(service.retryNode(executionId, 'node-1', ATTACKER_ID)).rejects.toThrow(
                NotFoundException,
            );
        });

        it('不存在的 executionId 重试：抛 NotFoundException', async () => {
            const { service } = buildService();
            await expect(service.retryNode('nonexistent-id', 'node-1', OWNER_ID)).rejects.toThrow(
                NotFoundException,
            );
        });
    });

    describe('fallbackNode 三态', () => {
        it('owner 回退成功：节点标记 completed', async () => {
            const [service, executionId] = await setupExecution();
            const execution = await service.fallbackNode(executionId, 'node-1', 'simplify', OWNER_ID);
            expect(execution.id).toBe(executionId);
            expect(execution.nodeStatuses['node-1']).toBe('completed');
        });

        it('非 owner 回退：抛 NotFoundException', async () => {
            const [service, executionId] = await setupExecution();
            await expect(
                service.fallbackNode(executionId, 'node-1', 'simplify', ATTACKER_ID),
            ).rejects.toThrow(NotFoundException);
        });

        it('不存在的 executionId 回退：抛 NotFoundException', async () => {
            const { service } = buildService();
            await expect(
                service.fallbackNode('nonexistent-id', 'node-1', 'skip', OWNER_ID),
            ).rejects.toThrow(NotFoundException);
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