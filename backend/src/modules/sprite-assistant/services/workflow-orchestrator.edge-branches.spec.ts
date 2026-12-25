import { WorkflowOrchestratorService } from './workflow-orchestrator.service';
import { InMemoryExecutionRepo, InMemoryRedis } from './execution-state.repository-mock';
import type { WorkflowExecutionEntity } from '../entities/workflow-execution.entity';
import type { AgentNode, WorkflowGraph } from '../workflow-types';

/**
 * WorkflowOrchestratorService 分支覆盖补缺 — Task 6.1.1（branches 72.72% → >=80）
 *
 * 本文件只补 workflow-orchestrator.service.spec.ts 既有用例未触达的分支：
 *   1. decomposeTask 模板缺失 → 单步兜底分解（matchTemplate 恒返回合法 id，
 *      该分支仅在上游模板注册表异常时可达，故对 workflow-templates 做 requireActual 局部 mock）
 *   2. retryNode 已达 MAX_RETRIES → 节点 failed + 持久化（不重跑）
 *   3. fallbackNode 回退后后继节点仍 pending → 续跑后继（nextNodeIds 循环命中分支）
 *   4. maxRetries=0 → executeNodeWithRetry 循环零进入直接判败
 *   5. onModuleInit 恢复扫描 DB 故障 → catch 不阻断启动
 *   6. cleanupExpired 过期终态行回收 + delete 故障 catch
 *   7. persist 的 version 惰性 SQL 表达式契约（调用 updateCalls 里记录的函数值）
 *
 * 信息时效：截至 2026-08-15
 */

// 仅本文件内生效：模板注册表返回 undefined，驱动 decomposeTask 兜底分支
jest.mock('../workflow-templates', () => {
    const actual = jest.requireActual('../workflow-templates');
    return { ...actual, getWorkflowTemplate: () => undefined };
});

const OWNER_ID = 'user-a';

function buildSingleNodeGraph(overrides: Partial<AgentNode> = {}): WorkflowGraph {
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
        ...overrides,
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

function buildTwoNodeGraph(): WorkflowGraph {
    const first: AgentNode = {
        id: 'n-a',
        name: '前置',
        role: 'analyst',
        systemPrompt: 'p',
        inputs: ['task'],
        outputs: ['result'],
        nextNodeIds: ['n-b'],
        maxRetries: 1,
        fallbackStrategy: 'simplify',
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
    return {
        id: 'two-node',
        name: '两节点图',
        nodes: [first, second],
        edges: [],
        startNodeId: 'n-a',
        endNodeId: 'n-b',
    };
}

function buildService(): {
    service: WorkflowOrchestratorService;
    repo: InMemoryExecutionRepo<WorkflowExecutionEntity>;
    redis: InMemoryRedis;
} {
    const repo = new InMemoryExecutionRepo<WorkflowExecutionEntity>();
    const redis = new InMemoryRedis();
    const service = new WorkflowOrchestratorService(
        repo.asRepository(),
        redis as unknown as never,
    );
    // 消除 5% 随机失败与真实延迟，保证断言确定性
    jest.spyOn(
        service as unknown as {
            simulateNodeExecution: (
                node: { id: string },
                state: Record<string, unknown>,
            ) => Promise<Record<string, unknown>>;
        },
        'simulateNodeExecution',
    ).mockImplementation(async () => ({ ok: true }));
    jest.spyOn(
        service as unknown as { sleep: (ms: number) => Promise<void> },
        'sleep',
    ).mockResolvedValue(undefined);
    return { service, repo, redis };
}

describe('WorkflowOrchestratorService 分支覆盖补缺（Task 6.1.1）', () => {
    it('decomposeTask：模板注册表缺失 → 单步兜底分解（reasoning 标注兜底）', async () => {
        const { service } = buildService();
        const decomposition = await service.decomposeTask('帮我写一篇脚本');
        expect(decomposition.nodes).toHaveLength(1);
        expect(decomposition.nodes[0].id).toBe('single_step');
        expect(decomposition.graph.startNodeId).toBe('single_step');
        expect(decomposition.reasoning).toContain('兜底');
    });

    it('retryNode：已达 MAX_RETRIES → 节点 failed 且 error 携带上限说明，不再重跑', async () => {
        const { service, repo } = buildService();
        const execution = await service.executeWorkflow(buildSingleNodeGraph(), '任务', OWNER_ID);
        // 模拟历史重试耗尽的持久化状态（DB 行直改，重启后同语义）
        const row = repo.rows.find((r) => r.executionId === execution.id)!;
        row.nodeResults['node-1'].retries = 3;
        row.errorMessage = '上一轮失败原因';
        repo.updateCalls.length = 0;

        // 顺带覆盖 toLoaded 的 errorMessage 存在分支（还原域对象携带 errorMessage）
        const before = await service.getExecution(execution.id, OWNER_ID);
        expect(before.errorMessage).toBe('上一轮失败原因');

        const result = await service.retryNode(execution.id, 'node-1', OWNER_ID);
        expect(result.nodeStatuses['node-1']).toBe('failed');
        expect(result.results['node-1'].error).toContain('最大重试次数');
        // 上限分支不进入 runNodes，无新增乐观锁写（仅 failed 落库一次）
        expect(repo.updateCalls).toHaveLength(1);
    });

    it('fallbackNode：后继节点仍 pending → 回退后续跑后继并完结', async () => {
        const { service, repo } = buildService();
        const graph = buildTwoNodeGraph();
        const execution = await service.executeWorkflow(graph, '任务', OWNER_ID);
        expect(execution.status).toBe('completed');

        // 模拟"n-a 完成后、n-b 开跑前"中断重启：DB 行上 n-b 回置 pending
        const row = repo.rows.find((r) => r.executionId === execution.id)!;
        row.nodeStatuses['n-b'] = 'pending';

        const result = await service.fallbackNode(execution.id, 'n-a', 'simplify', OWNER_ID);
        expect(result.nodeStatuses['n-a']).toBe('completed');
        expect(result.nodeStatuses['n-b']).toBe('completed');
        expect(result.status).toBe('completed');
    });

    it('maxRetries=0：executeNodeWithRetry 零进入循环 → 工作流直接判败', async () => {
        const { service } = buildService();
        const graph = buildSingleNodeGraph({ maxRetries: 0 });
        const execution = await service.executeWorkflow(graph, '任务', OWNER_ID);
        expect(execution.status).toBe('failed');
        expect(execution.errorMessage).toContain('执行失败');
        // 刻画当前实现：!success 分支仅置执行级 failed，节点状态停留在 running
        // （循环被进入且耗尽的路径才会写节点级 failed，见 executeNodeWithRetry 484-490）
        expect(execution.nodeStatuses['node-1']).toBe('running');
    });

    it('onModuleInit：恢复扫描 DB 故障 → catch 记录错误且不阻断启动', async () => {
        const { service, repo } = buildService();
        await service.executeWorkflow(buildSingleNodeGraph(), '任务', OWNER_ID);
        jest.spyOn(repo, 'find').mockRejectedValueOnce(new Error('db down'));
        await expect(service.onModuleInit()).resolves.toBeUndefined();
    });

    it('cleanupExpired：回收过期终态行（removed>0 且行被删除）', async () => {
        const { service, repo } = buildService();
        const execution = await service.executeWorkflow(buildSingleNodeGraph(), '任务', OWNER_ID);
        const row = repo.rows.find((r) => r.executionId === execution.id)!;
        row.status = 'completed';
        row.createdAt = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);

        await service.cleanupExpired();
        expect(repo.rows).toHaveLength(0);
    });

    it('cleanupExpired：delete 故障 → catch 记录警告且本轮静默结束', async () => {
        const { service, repo } = buildService();
        await service.executeWorkflow(buildSingleNodeGraph(), '任务', OWNER_ID);
        jest.spyOn(repo, 'delete').mockRejectedValueOnce(new Error('delete failed'));
        await expect(service.cleanupExpired()).resolves.toBeUndefined();
        expect(repo.rows.length).toBeGreaterThan(0);
    });

    it('persist：version 以惰性 SQL 表达式提交（乐观锁契约），WHERE 携带版本条件', async () => {
        const { service, repo } = buildService();
        const execution = await service.executeWorkflow(buildSingleNodeGraph(), '任务', OWNER_ID);
        expect(repo.updateCalls.length).toBeGreaterThan(0);
        const first = repo.updateCalls[0];
        // WHERE 复合条件：executionId + 加载时乐观锁版本
        expect(first.where).toMatchObject({ executionId: execution.id, version: 1 });
        // set.version 为函数值：真实 TypeORM 序列化为 SQL 表达式 "version + 1"，
        // 调用一次以验证契约（同时覆盖该箭头函数体）
        const versionSetter = first.set!.version as () => string;
        expect(typeof versionSetter).toBe('function');
        expect(versionSetter()).toBe('version + 1');
    });
});
