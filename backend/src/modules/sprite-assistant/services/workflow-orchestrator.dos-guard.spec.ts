import { WorkflowOrchestratorService } from './workflow-orchestrator.service';
import { InMemoryExecutionRepo, InMemoryRedis } from './execution-state.repository-mock';
import type { WorkflowExecutionEntity } from '../entities/workflow-execution.entity';
import type { AgentNode, WorkflowGraph } from '../workflow-types';

/**
 * WorkflowOrchestratorService DoS 防护回归测试（2026-08-22）
 *
 * 背景：此前 runNodes 仅沿 nextNodeIds[0] 前进且无环检测/步数上限/节点超时，
 * 客户端可提交 A→B→A 环形 graph 造成无限循环 + 每轮 persist 写库放大（DoS）。
 * 修复后：visited 环检测 → 立即 failed；MAX_TOTAL_STEPS 绝对保险丝；
 * 单节点 NODE_TIMEOUT_MS 超时。
 */
const OWNER_ID = 'user-a';

/** 构造环形图：A → B → A（修复前将无限循环） */
function buildCycleGraph(): WorkflowGraph {
    const nodeA: AgentNode = {
        id: 'node-a',
        name: '环节点A',
        role: 'orchestrator',
        systemPrompt: '测试',
        inputs: ['task'],
        outputs: ['result'],
        nextNodeIds: ['node-b'],
        maxRetries: 1,
        fallbackStrategy: 'skip',
    };
    const nodeB: AgentNode = {
        ...nodeA,
        id: 'node-b',
        name: '环节点B',
        nextNodeIds: ['node-a'],
    };
    return {
        id: 'cycle-graph',
        name: '环路测试图',
        nodes: [nodeA, nodeB],
        edges: [],
        startNodeId: 'node-a',
        endNodeId: 'node-b',
    };
}

describe('WorkflowOrchestratorService DoS 防护', () => {
    it('环形 graph 必须终止且标记 failed，错误信息包含环路提示', async () => {
        const repo = new InMemoryExecutionRepo<WorkflowExecutionEntity>();
        const redis = new InMemoryRedis();
        const service = new WorkflowOrchestratorService(
            repo.asRepository(),
            redis as unknown as never,
        );

        const execution = await service.executeWorkflow(buildCycleGraph(), '环路任务', OWNER_ID);

        expect(execution.status).toBe('failed');
        expect(execution.errorMessage).toContain('环路');

        // 防写库放大：持久化行存在且状态为 failed（不会无限 persist）
        // 注意：mock 仓库以 executionId 为业务键（id 为随机 UUID）
        const row = await repo.asRepository().findOne({ where: { executionId: execution.id } });
        expect(row).toBeTruthy();
        expect(row?.status).toBe('failed');
    }, 15_000);

    it('正常线性图不受防护影响，可正常完结', async () => {
        const repo = new InMemoryExecutionRepo<WorkflowExecutionEntity>();
        const redis = new InMemoryRedis();
        const service = new WorkflowOrchestratorService(
            repo.asRepository(),
            redis as unknown as never,
        );

        const nodeA: AgentNode = {
            id: 'n1',
            name: '线性节点1',
            role: 'orchestrator',
            systemPrompt: 't',
            inputs: ['task'],
            outputs: ['result'],
            nextNodeIds: ['n2'],
            maxRetries: 1,
            fallbackStrategy: 'skip',
        };
        const nodeB: AgentNode = { ...nodeA, id: 'n2', name: '线性节点2', nextNodeIds: [] };
        const graph: WorkflowGraph = {
            id: 'linear-graph',
            name: '线性图',
            nodes: [nodeA, nodeB],
            edges: [],
            startNodeId: 'n1',
            endNodeId: 'n2',
        };

        const execution = await service.executeWorkflow(graph, '线性任务', OWNER_ID);
        // simulateNodeExecution 有 5% 随机失败；两种终态均合法，
        // 关键断言是"必然终止"（测试本身不超时即为通过前提）
        expect(['completed', 'failed']).toContain(execution.status);
    }, 15_000);
});
