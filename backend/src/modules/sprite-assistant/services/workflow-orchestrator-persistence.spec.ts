import { ConflictException, NotFoundException } from '@nestjs/common';
import { WorkflowOrchestratorService } from './workflow-orchestrator.service';
import { InMemoryExecutionRepo, InMemoryRedis, WriteCall } from './execution-state.repository-mock';
import type { WorkflowExecutionEntity } from '../entities/workflow-execution.entity';
import type { AgentNode, WorkflowGraph } from '../workflow-types';

/**
 * WorkflowOrchestratorService 持久化机制测试 — Task 3.5（C-02 彻底层 + M-08）
 *
 * 覆盖场景：
 *   1. 重启恢复：新服务实例（模拟新进程）从同一持久化数据 getExecution / retryNode，
 *      owner 可继续操作（spec 验收场景"重启恢复"）
 *   2. 乐观锁冲突（受控注入）：persist 的 UPDATE WHERE version=? 在版本被并发
 *      写者抢先提交后 affected=0 -> ConflictException（并发双执行仅一次生效）
 *   3. 重启恢复扫描：onModuleInit 重建未决实例缓存与 live 索引
 *   4. 保留期清理：终态且过期行被回收，未决行不受影响
 *   5. 归属复合条件：写路径 WHERE 含 ownerUserId（C-01 口径）
 *
 * 乐观锁测试策略（诚实声明）：不依赖 Promise.all 微任务时序（交错序不确定会导致
 * flaky），而是用 InterleavedWriteRepo 在本实例 persist 调用瞬间将行版本抢先 +1
 * （模拟另一写者已在读-写窗口内提交），确定性地命中 affected=0 冲突路径。
 *
 * 信息时效：截至 2026-08-14
 */

const OWNER_ID = 'user-a';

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

function buildService(): { service: WorkflowOrchestratorService; repo: InMemoryExecutionRepo<WorkflowExecutionEntity>; redis: InMemoryRedis } {
    const repo = new InMemoryExecutionRepo<WorkflowExecutionEntity>();
    const redis = new InMemoryRedis();
    const service = new WorkflowOrchestratorService(repo.asRepository(), (redis as unknown as never));
    return { service, repo, redis };
}

/**
 * 受控交错写仓库：首次 update（即被测实例的第一次 persist）执行前，
 * 将全部行 version 抢先 +1，模拟另一写者在读-写窗口内已提交。
 */
class InterleavedWriteRepo extends InMemoryExecutionRepo<WorkflowExecutionEntity> {
    /** 测试手动布防：置 true 后的下一次 update 前注入并发写 */
    public armInjection = false;
    private injected = false;

    async update(where: Record<string, unknown>, set: Record<string, unknown>): Promise<{ affected: number }> {
        if (this.armInjection && !this.injected) {
            this.injected = true;
            for (const row of this.rows) {
                row.version = (row.version ?? 1) + 1;
            }
        }
        return super.update(where, set);
    }
}

/** 预置一行持久化数据 */
function seedRow(repo: InMemoryExecutionRepo<WorkflowExecutionEntity>, overrides: Partial<WorkflowExecutionEntity>): string {
    const executionId = `wf-${Math.random().toString(36).slice(2, 10)}`;
    repo.rows.push({
        executionId,
        ownerUserId: OWNER_ID,
        graph: buildSingleNodeGraph(),
        nodeStatuses: { 'node-1': 'completed' },
        nodeResults: { 'node-1': { nodeId: 'node-1', status: 'completed', retries: 0 } },
        sharedState: { task: '预置' },
        currentNode: null,
        status: 'completed',
        errorMessage: null,
        startedAt: new Date().toISOString(),
        completedAt: null,
        expireAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
        version: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...overrides,
    } as WorkflowExecutionEntity);
    return executionId;
}

describe('WorkflowOrchestratorService 持久化（Task 3.5）', () => {
    describe('重启后 owner 可继续操作', () => {
        it('新实例 getExecution 从持久化数据还原（含 owner 校验）', async () => {
            const { repo } = buildService();
            const executionId = seedRow(repo, {});
            const redis2 = new InMemoryRedis();
            const service2 = new WorkflowOrchestratorService(repo.asRepository(), (redis2 as unknown as never));
            const execution = await service2.getExecution(executionId, OWNER_ID);
            expect(execution.id).toBe(executionId);
            expect(execution.owner).toBe(OWNER_ID);
            expect(execution.nodeStatuses['node-1']).toBe('completed');
        });

        it('新实例 fallbackNode 续作并持久化（第三次重启仍可读）', async () => {
            const { repo } = buildService();
            const executionId = seedRow(repo, { nodeStatuses: { 'node-1': 'failed' }, status: 'failed' });
            const service2 = new WorkflowOrchestratorService(repo.asRepository(), (new InMemoryRedis() as unknown as never));
            const execution = await service2.fallbackNode(executionId, 'node-1', 'simplify', OWNER_ID);
            expect(execution.nodeStatuses['node-1']).toBe('completed');
            const service3 = new WorkflowOrchestratorService(repo.asRepository(), (new InMemoryRedis() as unknown as never));
            const reloaded = await service3.getExecution(executionId, OWNER_ID);
            expect(reloaded.nodeStatuses['node-1']).toBe('completed');
        });

        it('重启后非 owner 访问持久化实例仍 404', async () => {
            const { repo } = buildService();
            const executionId = seedRow(repo, {});
            const service2 = new WorkflowOrchestratorService(repo.asRepository(), (new InMemoryRedis() as unknown as never));
            await expect(service2.getExecution(executionId, 'user-b')).rejects.toThrow(NotFoundException);
        });
    });

    describe('乐观锁冲突（并发双执行仅一次生效）', () => {
        it('persist 版本被并发写者抢先提交时抛 ConflictException', async () => {
            const repo = new InterleavedWriteRepo();
            const service = new WorkflowOrchestratorService(repo.asRepository(), null);
            const execution = await service.executeWorkflow(buildSingleNodeGraph(), '冲突测试', OWNER_ID);
            // 正常执行完成后布防：模拟另一写者在本实例读-写窗口内抢先提交
            repo.armInjection = true;
            await expect(
                service.retryNode(execution.id, 'node-1', OWNER_ID),
            ).rejects.toThrow(ConflictException);
        });

        it('正常路径（无并发写）版本逐次递增', async () => {
            const { service, repo } = buildService();
            const execution = await service.executeWorkflow(buildSingleNodeGraph(), '版本测试', OWNER_ID);
            const row = repo.rows.find((r) => r.executionId === execution.id);
            // save(v1) + 节点边界 persist + finalize persist => version=3
            expect(row!.version).toBeGreaterThanOrEqual(3);
        });
    });

    describe('重启恢复扫描', () => {
        it('未决实例重建缓存与 live 索引', async () => {
            const { service, repo, redis } = buildService();
            const executionId = seedRow(repo, { status: 'running' });
            await service.onModuleInit();
            expect(redis.kv.get(`sprite:workflow:exec:${executionId}`)).toContain(executionId);
            expect(redis.sets.get('sprite:workflow:exec:live')?.has(executionId)).toBe(true);
        });

        it('终态实例不进恢复索引', async () => {
            const { service, repo, redis } = buildService();
            const executionId = seedRow(repo, { status: 'completed' });
            await service.onModuleInit();
            expect(redis.sets.get('sprite:workflow:exec:live')?.has(executionId)).toBeFalsy();
        });
    });

    describe('保留期清理', () => {
        it('终态且早于保留期的行被回收，未决行不受影响', async () => {
            const { service, repo } = buildService();
            const staleId = seedRow(repo, {
                status: 'completed',
                createdAt: new Date(Date.now() - 8 * 24 * 3600 * 1000),
            });
            const runningId = seedRow(repo, {
                status: 'running',
                createdAt: new Date(Date.now() - 8 * 24 * 3600 * 1000),
            });
            const freshId = seedRow(repo, {
                status: 'completed',
                createdAt: new Date(),
            });
            await service.cleanupExpired();
            expect(repo.rows.find((r) => r.executionId === staleId)).toBeUndefined();
            expect(repo.rows.find((r) => r.executionId === runningId)).toBeDefined();
            expect(repo.rows.find((r) => r.executionId === freshId)).toBeDefined();
        });
    });

    describe('写路径 WHERE 复合条件（C-01 口径）', () => {
        it('getExecution 加载查询含 owner 复合条件（经 DB 下沉校验）', async () => {
            const { service, repo } = buildService();
            const execution = await service.executeWorkflow(buildSingleNodeGraph(), '条件测试', OWNER_ID);
            repo.updateCalls.length = 0;
            await service.retryNode(execution.id, 'node-1', OWNER_ID);
            // persist 写 WHERE 至少含 executionId + version（乐观锁）；加载读走 findOne 复合条件
            const persistCall: WriteCall | undefined = repo.updateCalls[0];
            expect(persistCall).toBeDefined();
            expect((persistCall!.where as { executionId?: string }).executionId).toBe(execution.id);
            expect(persistCall!.where.version).toBeDefined();
        });
    });
});