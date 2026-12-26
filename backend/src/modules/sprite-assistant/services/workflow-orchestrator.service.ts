import {
    Injectable,
    Logger,
    NotFoundException,
    ConflictException,
    Inject,
    Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThan, QueryDeepPartialEntity } from 'typeorm';
import { Cron, CronExpression } from '@nestjs/schedule';
import { v4 as uuidv4 } from 'uuid';
import type Redis from 'ioredis';
import type {
    WorkflowGraph,
    AgentNode,
    WorkflowExecution,
    NodeResult,
    NodeStatus,
    TaskDecomposition,
    FallbackStrategy,
    WorkflowTemplateId,
} from '../workflow-types';
import { WORKFLOW_TEMPLATES, getWorkflowTemplate } from '../workflow-templates';
import { WorkflowExecutionEntity } from '../entities/workflow-execution.entity';
import { REDIS_DEFAULT_CLIENT } from '../../../common/redis/redis.module';
import { FallbackMatrixService } from '../../../common/fallback/fallback-matrix.service';
import { ExecutionStateCache, workflowCacheKey, WORKFLOW_LIVE_INDEX_KEY } from './execution-state.cache';
import { LLMRouterService } from '../../ai/services/llm-router.service';

/**
 * 已加载的执行实例（域对象 + 加载时乐观锁版本号）。
 * 写回时 WHERE version=? 条件更新，并发修改后到者 affected=0 抛冲突。
 */
interface LoadedExecution {
    execution: WorkflowExecution;
    version: number;
}

/**
 * Task 24.1-24.4 / Task 3.5: 工作流编排服务
 *
 * 存储架构（M-08 彻底层，替换原内存 Map）：
 *   - 主存储：PostgreSQL workflow_executions 表（事实源；重启不丢、多实例可达）
 *   - 快取层：Redis（读加速 + 重启恢复索引），fail-open
 *   - 兜底矩阵：EXECUTION_STATE 层由 PendingExecutionService 统一注册
 *     （本服务与待执行队列同属执行态层，不重复注册覆盖运行时状态）
 *
 * 并发控制（乐观锁读-验-写）：
 *   加载实例时取 version，写回执行 UPDATE ... WHERE execution_id=? AND version=?，
 *   affected=0 抛 ConflictException——并发 retryNode/fallbackNode 同一实例时
 *   仅先到者生效；runNodes 执行中的持久化同样受保护。
 *
 * 归属校验（C-02，Task 1.4 口径保持）：get/retry/fallback 的加载查询
 *   WHERE execution_id=? AND owner_user_id=? 复合条件下沉 DB，
 *   不匹配或不存在统一 404（防存在性探测）。
 *
 * 重启恢复语义（诚实声明）：恢复的是"可操作状态"——重启后 owner 仍可
 * getExecution 查询、retryNode/fallbackNode 续作；中断的 running 执行不自动
 * 续跑（节点执行器无检查点续跑机制，自动重放有重复副作用风险）。
 *
 * 参考来源：LangGraph 多 Agent 编排理念（TypeScript 简化版）
 * 由 SPRITE_WORKFLOW_USE_LLM 控制是否调用已注入的 LLMRouterService。
 */
@Injectable()
export class WorkflowOrchestratorService {
    private readonly logger = new Logger(WorkflowOrchestratorService.name);
    /** Redis 快取访问器 */
    private readonly cache: ExecutionStateCache;
    /** 最大重试次数 */
    private readonly MAX_RETRIES = 3;

/**
 * DoS 三重防护（2026-08-22 修复）：
 * 此前 runNodes 仅沿 nextNodeIds[0] 前进，无环检测/步数上限/节点超时，
 * 客户端可提交 A→B→A 环形 graph 造成无限循环 + 每轮 persist 写库放大。
 */
/** 单节点执行超时（毫秒）——防止慢节点拖死整个执行协程 */
private readonly NODE_TIMEOUT_MS = 30_000;
/** 单次执行总步数上限——环检测之外的绝对保险丝 */
private readonly MAX_TOTAL_STEPS = 100;
    /** 终态行保留期：7 天后由清理任务回收 */
    private readonly retentionMs = 7 * 24 * 60 * 60 * 1000;

    constructor(
        @InjectRepository(WorkflowExecutionEntity)
        private readonly repo: Repository<WorkflowExecutionEntity>,
        @Optional()
        @Inject(REDIS_DEFAULT_CLIENT)
        redis: Redis | null,
        @Optional()
        private readonly fallbackMatrix?: FallbackMatrixService,
        // 2026-08-23 P2：SPRITE_WORKFLOW_USE_LLM=true 时节点输出走真实 LLM 生成；
        // 可选注入（AiModule 已导入，正常装配可用），缺失/失败回落模拟并标注
        @Optional()
        private readonly llmRouter?: LLMRouterService,
    ) {
        this.cache = new ExecutionStateCache(redis);
    }

    /** 模块初始化：重启恢复扫描（未决实例重建缓存与索引） */
    async onModuleInit(): Promise<void> {
        await this.recoverUnsettledExecutions();
    }

    /**
     * Task 24.1: 执行工作流
     * 按拓扑顺序执行节点，节点间通过 sharedState 传递数据
     * C-02: ownerId 必传并记录到执行实例 owner 字段，供 get/retry/fallback 归属校验
     */
    async executeWorkflow(
        graph: WorkflowGraph,
        input: string,
        ownerId: string,
    ): Promise<WorkflowExecution> {
        const executionId = uuidv4();
        const nodeStatuses: Record<string, NodeStatus> = {};
        const results: Record<string, NodeResult> = {};

        for (const node of graph.nodes) {
            nodeStatuses[node.id] = 'pending';
            results[node.id] = { nodeId: node.id, status: 'pending', retries: 0 };
        }

        const execution: WorkflowExecution = {
            id: executionId,
            owner: ownerId,
            graph,
            currentNodeId: graph.startNodeId,
            nodeStatuses,
            results,
            sharedState: { task: input },
            startedAt: new Date().toISOString(),
            completedAt: null,
            status: 'running',
        };
        const entity = this.repo.create({
            executionId,
            ownerUserId: ownerId,
            graph,
            nodeStatuses,
            nodeResults: results,
            sharedState: execution.sharedState,
            currentNode: execution.currentNodeId,
            status: 'running',
            errorMessage: null,
            startedAt: execution.startedAt,
            completedAt: null,
            expireAt: new Date(Date.now() + this.retentionMs),
            version: 1,
        });
        await this.repo.save(entity);

        const loaded: LoadedExecution = { execution, version: 1 };
        await this.runNodes(loaded, graph.startNodeId);

        return loaded.execution;
    }

    /**
     * Task 24.2: 任务分解
     * 基于关键词匹配将任务路由到预定义工作流模板
     */
    async decomposeTask(task: string): Promise<TaskDecomposition> {
        const templateId = this.matchTemplate(task);
        const graph = getWorkflowTemplate(templateId);

        if (!graph) {
            return this.buildFallbackDecomposition(task);
        }

        return {
            task,
            nodes: graph.nodes,
            graph,
            reasoning: `任务关键词匹配到「${graph.name}」模板（${templateId}）`,
        };
    }

    /**
     * Task 24.4: 重试单个节点
     * C-02: 先以 DB 复合条件原子校验执行实例归属（owner === actorId），不匹配或不存在统一 404
     */
    async retryNode(executionId: string, nodeId: string, actorId: string): Promise<WorkflowExecution> {
        const loaded = await this.loadOwnedExecution(executionId, actorId);
        const execution = loaded.execution;

        const node = execution.graph.nodes.find((n: AgentNode) => n.id === nodeId);
        if (!node) {
            throw new Error(`节点不存在: ${nodeId}`);
        }

        const currentResult = execution.results[nodeId];
        if (currentResult.retries >= this.MAX_RETRIES) {
            execution.results[nodeId].error = `已达最大重试次数 ${this.MAX_RETRIES}`;
            execution.nodeStatuses[nodeId] = 'failed';
            await this.persist(loaded);
            return execution;
        }

        execution.nodeStatuses[nodeId] = 'pending';
        execution.results[nodeId].status = 'pending';
        execution.currentNodeId = nodeId;
        execution.status = 'running';

        await this.runNodes(loaded, nodeId);
        return execution;
    }

    /**
     * Task 24.4: 节点回退处理
     * C-02: 先以 DB 复合条件原子校验执行实例归属（owner === actorId），不匹配或不存在统一 404
     */
    async fallbackNode(
        executionId: string,
        nodeId: string,
        strategy: FallbackStrategy,
        actorId: string,
    ): Promise<WorkflowExecution> {
        const loaded = await this.loadOwnedExecution(executionId, actorId);
        const execution = loaded.execution;

        const node = execution.graph.nodes.find((n: AgentNode) => n.id === nodeId);
        if (!node) {
            throw new Error(`节点不存在: ${nodeId}`);
        }

        switch (strategy) {
            case 'simplify':
                this.logger.log(`节点 ${nodeId} 采用简化策略回退`);
                execution.results[nodeId] = {
                    nodeId,
                    status: 'completed',
                    output: { simplified: true, message: '已降级为简化处理' },
                    completedAt: new Date().toISOString(),
                    retries: execution.results[nodeId]?.retries ?? 0,
                };
                execution.nodeStatuses[nodeId] = 'completed';
                break;
            case 'switch_model':
                this.logger.log(`节点 ${nodeId} 采用切换模型策略回退`);
                execution.results[nodeId] = {
                    nodeId,
                    status: 'completed',
                    output: { switchedModel: true, message: '已切换到备用模型' },
                    completedAt: new Date().toISOString(),
                    retries: execution.results[nodeId]?.retries ?? 0,
                };
                execution.nodeStatuses[nodeId] = 'completed';
                break;
            case 'skip':
                this.logger.log(`节点 ${nodeId} 采用跳过策略回退`);
                execution.results[nodeId] = {
                    nodeId,
                    status: 'skipped',
                    completedAt: new Date().toISOString(),
                    retries: execution.results[nodeId]?.retries ?? 0,
                };
                execution.nodeStatuses[nodeId] = 'skipped';
                break;
            case 'abort':
                execution.status = 'failed';
                execution.errorMessage = `节点 ${nodeId} 执行中止`;
                execution.nodeStatuses[nodeId] = 'failed';
                execution.completedAt = new Date().toISOString();
                await this.persist(loaded);
                return execution;
        }

        // 回退后继续执行后续节点
        if (node.nextNodeIds.length > 0) {
            for (const nextId of node.nextNodeIds) {
                if (execution.nodeStatuses[nextId] === 'pending') {
                    execution.currentNodeId = nextId;
                    await this.runNodes(loaded, nextId);
                    return execution;
                }
            }
        }
        this.finalizeExecution(execution);
        await this.persist(loaded);

        return execution;
    }

    /**
     * 获取执行实例（C-02：归属校验下沉 DB 复合条件）
     * @throws NotFoundException 实例不存在或不属于当前调用者（同一异常，防存在性探测）
     */
    async getExecution(executionId: string, actorId: string): Promise<WorkflowExecution> {
        const loaded = await this.loadOwnedExecution(executionId, actorId);
        return loaded.execution;
    }

    // ====== 内部方法 ======

    /**
     * 以 DB 复合条件加载 owner 的执行实例（C-02 归属校验下沉）：
     * WHERE execution_id=? AND owner_user_id=?；未命中（不存在/非 owner 不可区分）
     * 统一抛 NotFoundException。加载同时取 version 供写回乐观锁。
     * 读路径：Redis 命中（且 owner 匹配）直接返回，未命中回源 DB 并回填。
     */
    private async loadOwnedExecution(
        executionId: string,
        actorId: string,
    ): Promise<LoadedExecution> {
        const cached = await this.cache.getJson<LoadedExecution>(workflowCacheKey(executionId));
        if (cached?.execution && cached.execution.owner === actorId) {
            return cached;
        }
        const row = await this.repo.findOne({
            where: { executionId, ownerUserId: actorId },
        });
        if (!row) {
            throw new NotFoundException(`执行实例 ${executionId} 不存在或无权访问`);
        }
        const loaded = this.toLoaded(row);
        const ttlSeconds = Math.max(
            1,
            Math.floor((new Date(row.expireAt).getTime() - Date.now()) / 1000),
        );
        await this.cache.setJson(workflowCacheKey(executionId), loaded, ttlSeconds);
        return loaded;
    }

    /**
     * 乐观锁写回（读-验-写）：
     * UPDATE workflow_executions SET ... , version=version+1
     * WHERE execution_id=? AND version=<加载时版本>
     * affected=0 -> ConflictException（并发修改，后到者被拒）
     * 写路径一致性：先库后删缓存。
     */
    private async persist(loaded: LoadedExecution): Promise<void> {
        const e = loaded.execution;
        const patch = {
            nodeStatuses: e.nodeStatuses,
            nodeResults: e.results,
            sharedState: e.sharedState,
            currentNode: e.currentNodeId,
            status: e.status,
            errorMessage: e.errorMessage ?? null,
            completedAt: e.completedAt,
            version: () => 'version + 1',
        } as unknown as QueryDeepPartialEntity<WorkflowExecutionEntity>;
        const result = await this.repo.update(
            { executionId: e.id, version: loaded.version },
            patch,
        );
        if (!result.affected || result.affected === 0) {
            throw new ConflictException(`执行实例 ${e.id} 并发冲突（版本 ${loaded.version} 已被修改），请刷新后重试`);
        }
        loaded.version += 1;
        await this.cache.del(workflowCacheKey(e.id));
    }

    /** 重启恢复扫描：未决（pending/running）实例重建 Redis 缓存与 live 索引 */
    private async recoverUnsettledExecutions(): Promise<void> {
        try {
            const states = ['pending', 'running'] as const;
            let recovered = 0;
            for (const status of states) {
                const rows = await this.repo.find({ where: { status } });
                for (const row of rows) {
                    const loaded = this.toLoaded(row);
                    const ttlSeconds = Math.max(
                        1,
                        Math.floor((new Date(row.expireAt).getTime() - Date.now()) / 1000),
                    );
                    await this.cache.setJson(workflowCacheKey(row.executionId), loaded, ttlSeconds);
                    await this.cache.addToIndex(WORKFLOW_LIVE_INDEX_KEY, row.executionId);
                    recovered++;
                }
            }
            this.logger.log(`重启恢复扫描完成：重建 ${recovered} 个未决工作流实例索引`);
        } catch (err) {
            this.logger.error(`重启恢复扫描失败（不阻断启动）: ${(err as Error).message}`);
        }
    }

    /**
     * 保留期 TTL 清理：仅回收已终态（completed/failed/cancelled）且过期的行；
     * 未决执行（pending/running）永不因 TTL 丢失。
     */
    @Cron(CronExpression.EVERY_DAY_AT_3AM)
    async cleanupExpired(): Promise<void> {
        try {
            const expired = new Date(Date.now() - this.retentionMs);
            const finalStates = ['completed', 'failed', 'cancelled'] as const;
            let removed = 0;
            for (const status of finalStates) {
                const result = await this.repo.delete({
                    status,
                    createdAt: LessThan(new Date(Date.now() - this.retentionMs)),
                });
                removed += result.affected ?? 0;
            }
            if (removed > 0) {
                this.logger.log(`保留期清理：回收 ${removed} 个终态过期工作流实例（阈值 ${expired.toISOString()}）`);
            }
        } catch (err) {
            this.logger.warn(`保留期清理任务失败（下轮重试）: ${(err as Error).message}`);
        }
    }

    /** 持久化行 -> 已加载实例（域对象 + 乐观锁版本） */
    private toLoaded(row: WorkflowExecutionEntity): LoadedExecution {
        return {
            version: row.version,
            execution: {
                id: row.executionId,
                owner: row.ownerUserId,
                graph: row.graph,
                currentNodeId: row.currentNode,
                nodeStatuses: row.nodeStatuses,
                results: row.nodeResults,
                sharedState: row.sharedState,
                startedAt: row.startedAt,
                completedAt: row.completedAt,
                status: row.status,
                ...(row.errorMessage ? { errorMessage: row.errorMessage } : {}),
            },
        };
    }

    /** 从指定节点开始按拓扑顺序执行（每个节点边界与终态均乐观锁持久化） */
    private async runNodes(
        loaded: LoadedExecution,
        startNodeId: string,
    ): Promise<void> {
        const execution = loaded.execution;
        let currentNodeId: string | null = startNodeId;

        // DoS 防护 1：环检测——本引擎为线性执行（仅沿 nextNodeIds[0]），
        // 节点重复访问即成环，立即失败并持久化，杜绝无限循环写库。
        const visited = new Set<string>();
        // DoS 防护 2：总步数上限（绝对保险丝）
        let steps = 0;

        while (currentNodeId) {
            const node = execution.graph.nodes.find((n) => n.id === currentNodeId);
            if (!node) break;

            if (visited.has(currentNodeId)) {
                execution.status = 'failed';
                execution.errorMessage = `检测到工作流环路: 节点 ${currentNodeId} 重复访问`;
                execution.completedAt = new Date().toISOString();
                this.logger.warn(`工作流 ${execution.id} 环路拦截 @ node=${currentNodeId}`);
                await this.persist(loaded);
                return;
            }
            visited.add(currentNodeId);

            if (++steps > this.MAX_TOTAL_STEPS) {
                execution.status = 'failed';
                execution.errorMessage = `超过单次执行最大步数限制(${this.MAX_TOTAL_STEPS})`;
                execution.completedAt = new Date().toISOString();
                await this.persist(loaded);
                return;
            }

            if (execution.status === 'cancelled') return;

            execution.currentNodeId = currentNodeId;
            execution.nodeStatuses[currentNodeId] = 'running';
            execution.results[currentNodeId] = {
                ...execution.results[currentNodeId],
                status: 'running',
                startedAt: new Date().toISOString(),
            };

            // DoS 防护 3：单节点执行超时
            const success = await this.executeNodeWithTimeout(node, execution);

            if (!success) {
                execution.nodeStatuses[currentNodeId] = 'failed';
                const result = execution.results[currentNodeId];
                result.status = 'failed';
                result.error ??= '节点执行失败或超时';
                result.completedAt = new Date().toISOString();
                execution.status = 'failed';
                execution.errorMessage = `节点 ${currentNodeId} 执行失败或超时`;
                execution.completedAt = new Date().toISOString();
                await this.persist(loaded);
                return;
            }

            await this.persist(loaded);

            // 移动到下一个节点
            currentNodeId = node.nextNodeIds[0] ?? null;
        }

        this.finalizeExecution(execution);
        await this.persist(loaded);
    }

    /**
     * 带超时的节点执行包装（DoS 防护 3）。
     *
     * 执行期间仅写入工作副本。超时后底层请求可能继续，迟到的结果不得覆盖失败终态。
     */
    private async executeNodeWithTimeout(
        node: AgentNode,
        execution: WorkflowExecution,
    ): Promise<boolean> {
        const timeoutMs = this.NODE_TIMEOUT_MS;
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            const draft = {
                ...execution,
                results: { ...execution.results },
                nodeStatuses: { ...execution.nodeStatuses },
                sharedState: { ...execution.sharedState },
            };
            const success = await Promise.race([
                this.executeNodeWithRetry(node, draft),
                new Promise<boolean>((_, reject) => {
                    timer = setTimeout(
                        () => reject(new Error(`节点 ${node.id} 执行超时(${timeoutMs}ms)`)),
                        timeoutMs,
                    );
                }),
            ]);
            execution.results[node.id] = draft.results[node.id];
            execution.nodeStatuses[node.id] = draft.nodeStatuses[node.id];
            execution.sharedState = draft.sharedState;
            return success;
        } catch (error) {
            this.logger.warn(`节点 ${node.id} 执行中止: ${(error as Error).message}`);
            return false;
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    /** 执行单个节点（带重试） */
    private async executeNodeWithRetry(
        node: AgentNode,
        execution: WorkflowExecution,
    ): Promise<boolean> {
        const maxRetries = node.maxRetries ?? this.MAX_RETRIES;
        let attempt = 0;

        while (attempt < maxRetries) {
            try {
                const output = await this.simulateNodeExecution(node, execution.sharedState);
                execution.results[node.id] = {
                    nodeId: node.id,
                    status: 'completed',
                    output,
                    startedAt: execution.results[node.id]?.startedAt,
                    completedAt: new Date().toISOString(),
                    retries: attempt,
                };
                execution.nodeStatuses[node.id] = 'completed';

                // 将输出合并到共享状态
                if (output && typeof output === 'object') {
                    execution.sharedState = { ...execution.sharedState, ...(output as Record<string, unknown>) };
                }
                return true;
            } catch (error) {
                attempt++;
                const errorMsg = (error as Error).message;
                this.logger.warn(`节点 ${node.id} 第 ${attempt} 次执行失败: ${errorMsg}`);

                if (attempt >= maxRetries) {
                    execution.results[node.id] = {
                        nodeId: node.id,
                        status: 'failed',
                        error: errorMsg,
                        retries: attempt,
                    };
                    execution.nodeStatuses[node.id] = 'failed';

                    // 尝试回退策略
                    if (node.fallbackStrategy && node.fallbackStrategy !== 'abort') {
                        return await this.applyFallback(node, execution);
                    }
                    return false;
                }
                await this.sleep(500 * attempt);
            }
        }
        return false;
    }

    /** 应用回退策略（内部调用） */
    private async applyFallback(
        node: AgentNode,
        execution: WorkflowExecution,
    ): Promise<boolean> {
        const strategy = node.fallbackStrategy ?? 'skip';
        this.logger.log(`节点 ${node.id} 应用回退策略: ${strategy}`);

        if (strategy === 'skip') {
            execution.results[node.id] = {
                nodeId: node.id,
                status: 'skipped',
                completedAt: new Date().toISOString(),
                retries: execution.results[node.id]?.retries ?? 0,
            };
            execution.nodeStatuses[node.id] = 'skipped';
            return true;
        }

        // simplify / switch_model：标记为完成但标注降级
        execution.results[node.id] = {
            nodeId: node.id,
            status: 'completed',
            output: { degraded: true, strategy, message: `已采用 ${strategy} 策略降级处理` },
            completedAt: new Date().toISOString(),
            retries: execution.results[node.id]?.retries ?? 0,
        };
        execution.nodeStatuses[node.id] = 'completed';
        return true;
    }

    /**
     * 节点执行（2026-08-23 P2）：
     * - 默认模拟实现：输出对象带 simulated:true 标记（下游/前端可识别非真实产物）
     * - SPRITE_WORKFLOW_USE_LLM=true 且 LLMRouterService 可注入时走真实生成，
     *   失败回落模拟并标注 _llmFallback，保持向后兼容
     */
    private async simulateNodeExecution(
        node: AgentNode,
        state: Record<string, unknown>,
    ): Promise<Record<string, unknown>> {
        if (this.shouldUseLlm()) {
            try {
                return await this.generateNodeOutputWithLlm(node, state);
            } catch (err) {
                this.logger.warn(
                    `节点 ${node.id} LLM 生成失败，回落模拟: ${(err as Error).message}`,
                );
                return {
                    ...(await this.buildSimulatedOutput(node, state)),
                    simulated: true,
                    _llmFallback: (err as Error).message.slice(0, 200),
                };
            }
        }

        const baseOutput = await this.buildSimulatedOutput(node, state);
        return { ...baseOutput, simulated: true };
    }

    /** LLM 真实生成开关：环境变量 + 服务可用性双重判定 */
    private shouldUseLlm(): boolean {
        return process.env.SPRITE_WORKFLOW_USE_LLM === 'true' && !!this.llmRouter;
    }

    /** 模拟输出（保留既有 5% 随机失败用于重试/回退演练） */
    private async buildSimulatedOutput(
        node: AgentNode,
        state: Record<string, unknown>,
    ): Promise<Record<string, unknown>> {
        // 模拟网络 / LLM 延迟
        await this.sleep(100 + Math.random() * 200);

        // 模拟 5% 随机失败率（测试重试与回退机制）
        if (Math.random() < 0.05) {
            throw new Error(`节点 ${node.id} 模拟执行失败`);
        }

        const baseOutput: Record<string, unknown> = {
            _nodeId: node.id,
            _role: node.role,
            _timestamp: new Date().toISOString(),
        };

        for (const outputKey of node.outputs) {
            baseOutput[outputKey] = `[${node.name}] 已生成 ${outputKey}（模拟输出，输入: ${JSON.stringify(state).slice(0, 80)}）`;
        }

        return baseOutput;
    }

    /** LLM 真实生成节点输出：要求返回 JSON，解析失败即抛错由上层回落模拟 */
    private async generateNodeOutputWithLlm(
        node: AgentNode,
        state: Record<string, unknown>,
    ): Promise<Record<string, unknown>> {
        const prompt = [
            `你是工作流中的节点「${node.name}」（角色: ${node.role}）。`,
            `节点指令: ${node.systemPrompt}`,
            `必须生成的输出字段: ${JSON.stringify(node.outputs)}`,
            `当前共享状态: ${JSON.stringify(state).slice(0, 1000)}`,
            '请仅输出一个 JSON 对象（不要多余文本），键为上述输出字段。',
        ].join('\n');

        const result = await this.llmRouter!.chat(prompt, {
            strategy: 'low-cost',
            taskType: 'chat',
            temperature: 0.7,
            timeout: 20_000,
        });

        const match = result.content.match(/\{[\s\S]*\}/);
        if (!match) throw new Error('LLM 未返回 JSON');
        const parsed = JSON.parse(match[0]) as Record<string, unknown>;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('LLM 返回的 JSON 不是对象');
        }
        return {
            ...parsed,
            _nodeId: node.id,
            _role: node.role,
            _timestamp: new Date().toISOString(),
            simulated: false,
            _generatedBy: `llm:${result.model}`,
        };
    }

    /** 基于关键词匹配工作流模板 */
    private matchTemplate(task: string): WorkflowTemplateId {
        const lower = task.toLowerCase();
        if (/创作|文案|内容|写|标题|脚本|文章/.test(task)) {
            return 'content_creation';
        }
        if (/分析|数据|统计|报表|趋势|洞察/.test(task)) {
            return 'data_analysis';
        }
        if (/客服|回复|咨询|问答|用户消息|售后/.test(lower)) {
            return 'customer_response';
        }
        return 'content_creation';
    }

    /** 构建兜底分解（无法匹配模板时） */
    private buildFallbackDecomposition(task: string): TaskDecomposition {
        const node: AgentNode = {
            id: 'single_step',
            name: '直接处理',
            role: 'orchestrator',
            systemPrompt: '直接处理用户任务',
            inputs: ['task'],
            outputs: ['result'],
            nextNodeIds: [],
            maxRetries: 3,
            fallbackStrategy: 'simplify',
        };
        return {
            task,
            nodes: [node],
            graph: {
                id: 'fallback_single',
                name: '单步兜底工作流',
                nodes: [node],
                edges: [],
                startNodeId: 'single_step',
                endNodeId: 'single_step',
            },
            reasoning: '无法匹配预定义模板，使用单步兜底工作流',
        };
    }

    /** 完成执行实例 */
    private finalizeExecution(execution: WorkflowExecution): void {
        execution.status = 'completed';
        execution.currentNodeId = null;
        execution.completedAt = new Date().toISOString();
    }

    private sleep(ms: number): Promise<void> {
        return new Promise((r) => setTimeout(r, ms));
    }
}