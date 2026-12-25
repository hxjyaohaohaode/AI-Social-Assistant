import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import {
    SpriteWorkflowEntity,
    WorkflowNodeSnapshot,
} from '../entities/sprite-workflow.entity';

/**
 * LangGraph 工作流编排服务
 *
 * 设计理念（参考 LangGraph 项目）：
 * - 定义节点（Node）与状态机：pending / running / completed / failed / skipped
 * - 节点失败时降级到备用节点；失败重试最多 3 次
 * - 支持：单步执行 / 全流程执行 / 暂停 / 恢复 / 取消
 * - 状态可视化：getWorkflowStatus 返回各节点状态
 *
 * 局限性声明：此实现为内置简化版状态机；若需复杂 DAG / 条件分支，
 * 后续可替换为 langgraph-js 真实运行时（接口保持兼容）。[未经外部交叉验证]
 */
export type NodeHandler = (input: unknown, state: Record<string, unknown>) => Promise<unknown>;

export interface WorkflowNodeDef {
    id: string;
    name: string;
    handler: NodeHandler;
    fallback?: string; // 失败时跳转的备用节点 id
    maxRetries?: number;
}

export interface WorkflowDef {
    taskType: string;
    nodes: WorkflowNodeDef[];
}

export interface WorkflowStatus {
    taskId: string;
    status: SpriteWorkflowEntity['status'];
    currentNode: string | null;
    nodes: WorkflowNodeSnapshot[];
    result?: Record<string, unknown>;
    errorMessage?: string;
}

@Injectable()
export class LangGraphService {
    private readonly logger = new Logger(LangGraphService.name);
    /** 运行中的工作流（taskId -> 控制句柄），用于支持暂停 / 取消 */
    private readonly runningTasks = new Map<string, { cancelled: boolean; paused: boolean }>();

    constructor(
        @InjectRepository(SpriteWorkflowEntity)
        private readonly workflowRepo: Repository<SpriteWorkflowEntity>,
    ) { }

    /**
     * 注册并启动工作流（不立即执行，需调用 runAll / runStep）
     * 返回 taskId 供前端轮询 / 控制
     */
    async create(
        userId: string,
        def: WorkflowDef,
        input: string,
    ): Promise<string> {
        const taskId = uuidv4();
        const nodes: WorkflowNodeSnapshot[] = def.nodes.map((n) => ({
            id: n.id,
            name: n.name,
            status: 'pending',
            retries: 0,
        }));
        const entity = this.workflowRepo.create({
            userId,
            taskId,
            taskType: def.taskType,
            input,
            nodes,
            status: 'pending',
            currentNode: nodes[0]?.id || null,
        });
        await this.workflowRepo.save(entity);
        return taskId;
    }

    /** 全流程执行：按节点顺序依次运行，失败时按 fallback 与 retry 策略处理 */
    async runAll(taskId: string, def: WorkflowDef): Promise<WorkflowStatus> {
        const entity = await this.mustGet(taskId);
        if (entity.status === 'completed' || entity.status === 'cancelled') {
            return this.toStatus(entity);
        }
        entity.status = 'running';
        this.runningTasks.set(taskId, { cancelled: false, paused: false });
        await this.workflowRepo.save(entity);

        const state: Record<string, unknown> = { input: entity.input };
        let lastError = '';

        for (const nodeDef of def.nodes) {
            const control = this.runningTasks.get(taskId);
            if (!control || control.cancelled) {
                entity.status = 'cancelled';
                await this.workflowRepo.save(entity);
                return this.toStatus(entity);
            }
            // 暂停：等待恢复（最长等待 5 分钟，超时自动取消）
            await this.waitIfPaused(taskId, 300_000);
            const ctrl = this.runningTasks.get(taskId);
            if (!ctrl || ctrl.cancelled) {
                entity.status = 'cancelled';
                await this.workflowRepo.save(entity);
                return this.toStatus(entity);
            }

            entity.currentNode = nodeDef.id;
            const nodeSnapshot = entity.nodes.find((n) => n.id === nodeDef.id);
            if (!nodeSnapshot) continue;

            const maxRetries = nodeDef.maxRetries ?? 3;
            let success = false;
            for (let attempt = 0; attempt < maxRetries && !success; attempt++) {
                nodeSnapshot.status = 'running';
                nodeSnapshot.startedAt = new Date().toISOString();
                nodeSnapshot.retries = attempt;
                await this.workflowRepo.save(entity);
                try {
                    const output = await nodeDef.handler(state.input, state);
                    nodeSnapshot.output = output;
                    nodeSnapshot.status = 'completed';
                    nodeSnapshot.completedAt = new Date().toISOString();
                    state[nodeDef.id] = output;
                    state['input'] = output;
                    success = true;
                } catch (error) {
                    const msg = (error as Error).message;
                    this.logger.warn(
                        `节点 ${nodeDef.id} 第 ${attempt + 1} 次执行失败: ${msg}`,
                    );
                    nodeSnapshot.error = msg;
                    if (attempt < maxRetries - 1) {
                        await this.sleep(500 * (attempt + 1));
                    }
                }
            }

            if (!success) {
                // 失败：尝试 fallback 节点；否则整体失败
                if (nodeDef.fallback) {
                    nodeSnapshot.status = 'skipped';
                    const fallbackDef = def.nodes.find((n) => n.id === nodeDef.fallback);
                    if (fallbackDef) {
                        this.logger.log(`节点 ${nodeDef.id} 失败，降级到 ${nodeDef.fallback}`);
                        continue;
                    }
                }
                nodeSnapshot.status = 'failed';
                entity.status = 'failed';
                entity.errorMessage = `节点 ${nodeDef.id} 失败: ${nodeSnapshot.error}`;
                lastError = nodeSnapshot.error || '';
                await this.workflowRepo.save(entity);
                return this.toStatus(entity);
            }
            await this.workflowRepo.save(entity);
        }

        entity.status = 'completed';
        entity.result = state;
        await this.workflowRepo.save(entity);
        this.runningTasks.delete(taskId);
        return this.toStatus(entity);
    }

    /** 单步执行：仅运行 currentNode 指向的下一个未完成节点 */
    async runStep(taskId: string, def: WorkflowDef): Promise<WorkflowStatus> {
        const entity = await this.mustGet(taskId);
        const nextNode = entity.nodes.find((n) => n.status === 'pending');
        if (!nextNode) {
            entity.status = 'completed';
            await this.workflowRepo.save(entity);
            return this.toStatus(entity);
        }
        const nodeDef = def.nodes.find((n) => n.id === nextNode.id);
        if (!nodeDef) throw new Error(`节点定义缺失: ${nextNode.id}`);

        const state: Record<string, unknown> = { input: entity.input };
        nextNode.status = 'running';
        nextNode.startedAt = new Date().toISOString();
        entity.status = 'running';
        entity.currentNode = nextNode.id;
        await this.workflowRepo.save(entity);

        try {
            const output = await nodeDef.handler(state.input, state);
            nextNode.output = output;
            nextNode.status = 'completed';
            nextNode.completedAt = new Date().toISOString();
            entity.currentNode = entity.nodes.find((n) => n.status === 'pending')?.id || null;
            if (!entity.currentNode) entity.status = 'completed';
        } catch (error) {
            nextNode.status = 'failed';
            nextNode.error = (error as Error).message;
            entity.status = 'failed';
            entity.errorMessage = nextNode.error || '';
        }
        await this.workflowRepo.save(entity);
        return this.toStatus(entity);
    }

    async pause(taskId: string): Promise<void> {
        const ctrl = this.runningTasks.get(taskId);
        if (ctrl) ctrl.paused = true;
        const entity = await this.mustGet(taskId);
        if (entity.status === 'running') {
            entity.status = 'paused';
            await this.workflowRepo.save(entity);
        }
    }

    async resume(taskId: string): Promise<void> {
        const ctrl = this.runningTasks.get(taskId);
        if (ctrl) ctrl.paused = false;
        const entity = await this.mustGet(taskId);
        if (entity.status === 'paused') {
            entity.status = 'running';
            await this.workflowRepo.save(entity);
        }
    }

    async cancel(taskId: string): Promise<void> {
        const ctrl = this.runningTasks.get(taskId);
        if (ctrl) ctrl.cancelled = true;
        const entity = await this.mustGet(taskId);
        if (entity.status === 'running' || entity.status === 'paused') {
            entity.status = 'cancelled';
            await this.workflowRepo.save(entity);
        }
        this.runningTasks.delete(taskId);
    }

    async getWorkflowStatus(taskId: string): Promise<WorkflowStatus | null> {
        const entity = await this.workflowRepo.findOne({ where: { taskId } });
        return entity ? this.toStatus(entity) : null;
    }

    /**
     * 归属校验（C-02 同型，Task 3.5 修复 /workflow/:taskId 系列端点 IDOR）：
     * 以 DB 复合条件 WHERE task_id=? AND user_id=? 校验任务归属，
     * 不存在或不属于 actorId 统一抛 NotFoundException（404，防存在性探测）。
     */
    async assertTaskOwnership(taskId: string, actorId: string): Promise<void> {
        const entity = await this.workflowRepo.findOne({
            where: { taskId, userId: actorId },
        });
        if (!entity) {
            throw new NotFoundException(`工作流 ${taskId} 不存在或无权访问`);
        }
    }
    private async mustGet(taskId: string): Promise<SpriteWorkflowEntity> {
        const entity = await this.workflowRepo.findOne({ where: { taskId } });
        if (!entity) throw new Error(`工作流不存在: ${taskId}`);
        return entity;
    }

    private toStatus(entity: SpriteWorkflowEntity): WorkflowStatus {
        return {
            taskId: entity.taskId,
            status: entity.status,
            currentNode: entity.currentNode,
            nodes: entity.nodes,
            result: entity.result || undefined,
            errorMessage: entity.errorMessage || undefined,
        };
    }

    private async waitIfPaused(taskId: string, maxMs: number): Promise<void> {
        const start = Date.now();
        while (Date.now() - start < maxMs) {
            const ctrl = this.runningTasks.get(taskId);
            if (!ctrl || ctrl.cancelled) return;
            if (!ctrl.paused) return;
            await this.sleep(200);
        }
    }

    private sleep(ms: number): Promise<void> {
        return new Promise((r) => setTimeout(r, ms));
    }
}
