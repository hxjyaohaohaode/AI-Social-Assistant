import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { getQueueToken } from '@nestjs/bullmq';
import type { FindOneOptions } from 'typeorm';
import type { Job } from 'bullmq';
import { AgentTriggerService } from './agent-trigger.service';
import { AgentTriggerProcessor } from './agent-trigger.processor';
import { AgentTaskEntity } from './agent-task.entity';
import { AGENT_TRIGGER_QUEUE } from '../../../queue/queue-names';
import { ClosedLoopToolsInitializer } from '../tools/closed-loop-tools.initializer';
import { ToolRegistryService } from '../tools/tool-registry.service';
import { NotificationService } from '../../notification/notification.service';
import type { NotificationEntity } from '../../../database/entities/notification.entity';

/**
 * Task 4.3 智能体集群与闭环双向挂接 — 双向单元测试
 *
 * 覆盖两个方向：
 *   loop→agent：AgentTriggerService.dispatch 落库 AgentTaskEntity + 入队
 *               AGENT_TRIGGER_QUEUE（含幂等去重 / 未配置事件 / 故障隔离）
 *   agent→loop：ClosedLoopToolsInitializer 在 onModuleInit 注册的 4 个闭环节点
 *               工具可被 ToolRegistryService 发现（含喂给 LLM 的调度 schema）
 *   processor ：AgentTriggerProcessor.executeByType 按 taskType 分派到正确执行器
 *
 * 隔离决策：WorkerHost 基类仅含惰性 getter（@nestjs/bullmq 11，已读源码确认），
 * 不在 onModuleInit 创建真实 Redis Worker，故 processor 可安全进入 TestingModule；
 * Repository 与 Queue 全部以行为级 mock 注入（token 分别为
 * getRepositoryToken(AgentTaskEntity) 与 getQueueToken('agent-trigger')，
 * 与 @InjectRepository / @InjectQueue 的注入 token 一致，源码已核实）。
 *
 * 信息时效：截至 2026-08-15
 */

// ====== mock 基建（禁止 any：全部显式签名） ======

type TaskCreateMock = jest.Mock<AgentTaskEntity, [Partial<AgentTaskEntity>]>;
type TaskSaveMock = jest.Mock<Promise<AgentTaskEntity>, [AgentTaskEntity]>;
type TaskFindOneMock = jest.Mock<Promise<AgentTaskEntity | null>, [FindOneOptions<AgentTaskEntity>]>;
type QueueAddMock = jest.Mock<Promise<{ id: string }>, [string, Record<string, unknown>, (Record<string, unknown> | undefined)?]>;
type NotificationCreateMock = jest.Mock<Promise<NotificationEntity>, [string, string, string, string, (Record<string, unknown> | undefined)?]>;

interface TaskRepoMock {
    create: TaskCreateMock;
    save: TaskSaveMock;
    findOne: TaskFindOneMock;
}

/** 构造最小任务实体（字段全覆盖，按需覆盖） */
function buildTask(overrides: Partial<AgentTaskEntity>): AgentTaskEntity {
    return {
        id: 'task-001',
        ownerId: 'user-001',
        triggerEvent: 'publish.failed',
        taskType: 'publish_failure_diagnostic',
        sourceModule: 'publish',
        payload: {},
        status: 'pending',
        result: null,
        errorMessage: null,
        dedupeKey: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...overrides,
    };
}

function buildTaskRepo(): TaskRepoMock {
    return {
        create: jest.fn<AgentTaskEntity, [Partial<AgentTaskEntity>]>(
            (input) => ({ ...input }) as AgentTaskEntity,
        ),
        save: jest.fn<Promise<AgentTaskEntity>, [AgentTaskEntity]>(
            (entity) => Promise.resolve({ ...entity, id: entity.id || 'task-001' }),
        ),
        findOne: jest.fn<Promise<AgentTaskEntity | null>, [FindOneOptions<AgentTaskEntity>]>(
            () => Promise.resolve(null),
        ),
    };
}

function buildQueueAdd(): QueueAddMock {
    return jest.fn<Promise<{ id: string }>, [string, Record<string, unknown>, (Record<string, unknown> | undefined)?]>(
        () => Promise.resolve({ id: 'job-001' }),
    );
}

function buildNotificationCreate(): NotificationCreateMock {
    return jest.fn<Promise<NotificationEntity>, [string, string, string, string, (Record<string, unknown> | undefined)?]>(
        () => Promise.resolve({ id: 'notification-001' } as NotificationEntity),
    );
}

/** 构造最小 BullMQ Job（仅用 data.taskId 驱动 process） */
function buildJob(taskId: string): Job<Record<string, unknown>> {
    return { id: `job-${taskId}`, name: 'agent-trigger', data: { taskId } } as unknown as Job<Record<string, unknown>>;
}

// ====== loop→agent 方向：AgentTriggerService.dispatch ======

describe('AgentTriggerService dispatch（Task 4.3 loop→agent 方向）', () => {
    async function buildHarness(): Promise<{ service: AgentTriggerService; taskRepo: TaskRepoMock; queueAdd: QueueAddMock }> {
        const taskRepo = buildTaskRepo();
        const queueAdd = buildQueueAdd();
        const moduleRef = await Test.createTestingModule({
            providers: [
                AgentTriggerService,
                { provide: getRepositoryToken(AgentTaskEntity), useValue: taskRepo },
                { provide: getQueueToken(AGENT_TRIGGER_QUEUE), useValue: { add: queueAdd } },
            ],
        }).compile();
        return { service: moduleRef.get(AgentTriggerService), taskRepo, queueAdd };
    }

    it('review.rejected → 落库 AgentTaskEntity（映射表字段 + dedupeKey）且入队 AGENT_TRIGGER_QUEUE', async () => {
        const { service, taskRepo, queueAdd } = await buildHarness();

        const saved = await service.dispatch('review.rejected', {
            ownerId: 'user-001',
            reviewId: 'rev-100',
            contentId: 'c-1',
            contentTitle: '爆款标题',
            rejectReason: '质量不达标',
            stage: 'first',
        });

        expect(saved?.id).toBe('task-001');
        expect(saved?.status).toBe('pending');
        // 落库字段来自 CLOSED_LOOP_AGENT_TRIGGERS 单一事实源（非硬编码）
        const created = taskRepo.create.mock.calls[0][0];
        expect(created.taskType).toBe('review_reject_revision_advisor');
        expect(created.sourceModule).toBe('review');
        expect(created.triggerEvent).toBe('review.rejected');
        expect(created.ownerId).toBe('user-001');
        // 幂等键 = `事件:dedupeField资源ID`（review.rejected → reviewId）
        expect(created.dedupeKey).toBe('review.rejected:rev-100');
        // 入队：队列名 / 载荷 / 重试策略
        expect(queueAdd).toHaveBeenCalledTimes(1);
        expect(queueAdd.mock.calls[0][0]).toBe(AGENT_TRIGGER_QUEUE);
        expect(queueAdd.mock.calls[0][1]).toEqual({ taskId: 'task-001' });
        const jobOpts = queueAdd.mock.calls[0][2] as { attempts: number; backoff: { type: string; delay: number } };
        expect(jobOpts.attempts).toBe(3);
        expect(jobOpts.backoff).toEqual({ type: 'exponential', delay: 2000 });
    });

    it('幂等：同 dedupeKey 已有 pending 任务 → 返回 null，不新建不入队（未决判定含 pending/running 两态）', async () => {
        const { service, taskRepo, queueAdd } = await buildHarness();
        taskRepo.findOne.mockResolvedValueOnce(
            buildTask({ status: 'pending', dedupeKey: 'review.rejected:rev-100' }),
        );

        const result = await service.dispatch('review.rejected', {
            ownerId: 'user-001',
            reviewId: 'rev-100',
        });

        expect(result).toBeNull();
        // 未决查询必须同时覆盖 pending 与 running（防事件风暴的语义基础）
        expect(taskRepo.findOne.mock.calls[0][0].where).toEqual([
            { dedupeKey: 'review.rejected:rev-100', status: 'pending' },
            { dedupeKey: 'review.rejected:rev-100', status: 'running' },
        ]);
        expect(taskRepo.create).not.toHaveBeenCalled();
        expect(taskRepo.save).not.toHaveBeenCalled();
        expect(queueAdd).not.toHaveBeenCalled();
    });

    it('未配置事件 → 返回 null 不查重不落库不入队（业务侧无需感知映射表）', async () => {
        const { service, taskRepo, queueAdd } = await buildHarness();

        const result = await service.dispatch('review.approved', { ownerId: 'user-001', reviewId: 'rev-100' });

        expect(result).toBeNull();
        expect(taskRepo.findOne).not.toHaveBeenCalled();
        expect(taskRepo.create).not.toHaveBeenCalled();
        expect(taskRepo.save).not.toHaveBeenCalled();
        expect(queueAdd).not.toHaveBeenCalled();
    });

    it('故障隔离：落库抛错 → dispatch 吞异常返回 null（闭环主业务不受影响），且不入队指向不存在任务的 job', async () => {
        const { service, taskRepo, queueAdd } = await buildHarness();
        taskRepo.save.mockRejectedValueOnce(new Error('db down'));

        const result = await service.dispatch('publish.failed', {
            ownerId: 'user-001',
            recordId: 'rec-9',
            platform: 'douyin',
            errorMessage: 'network timeout',
        });

        expect(result).toBeNull();
        // 顺带验证跨事件映射：publish.failed 的 dedupeField 为 recordId
        const created = taskRepo.create.mock.calls[0][0];
        expect(created.taskType).toBe('publish_failure_diagnostic');
        expect(created.dedupeKey).toBe('publish.failed:rec-9');
        // 落库失败 → 不入队（避免队列消费到幽灵 taskId）
        expect(queueAdd).not.toHaveBeenCalled();
    });
});

// ====== agent→loop 方向：ClosedLoopToolsInitializer 注册工具可被发现 ======

describe('ClosedLoopToolsInitializer（Task 4.3 agent→loop 方向）', () => {
    async function buildHarness(): Promise<{ registry: ToolRegistryService }> {
        const moduleRef = await Test.createTestingModule({
            providers: [ClosedLoopToolsInitializer, ToolRegistryService],
        }).compile();
        // TestingModule.compile() 不驱动 lifecycle 钩子（实测验证）：显式调用 onModuleInit 完成注册
        await moduleRef.get(ClosedLoopToolsInitializer).onModuleInit();
        return { registry: moduleRef.get(ToolRegistryService) };
    }

    it('onModuleInit 注册 4 个闭环节点工具，可被 ToolRegistryService 发现并进入 LLM 调度 schema', async () => {
        const { registry } = await buildHarness();
        const closedLoopTools = [
            'create_topic_from_feedback',
            'trigger_content_review',
            'query_publish_status',
            'rescore_lead',
        ];

        for (const name of closedLoopTools) {
            expect(registry.has(name)).toBe(true);
        }
        // 智能体实际调度入口：喂给 LLM 的 function-calling schema 必须包含全部闭环工具
        const schemaNames = registry.toOpenAIToolsSchema().map((item) => item.function.name);
        expect(schemaNames).toEqual(expect.arrayContaining(closedLoopTools));
        // 元信息语义抽检：查询工具低风险，写工具需确认（三级信任策略）
        expect(registry.getMetadata('query_publish_status')?.category).toBe('query');
        expect(registry.getMetadata('query_publish_status')?.riskLevel).toBe('low');
        expect(registry.getMetadata('trigger_content_review')?.requiresConfirmation).toBe(true);
        expect(registry.getMetadata('rescore_lead')?.requiresConfirmation).toBe(true);
        expect(registry.getMetadata('create_topic_from_feedback')?.requiresConfirmation).toBe(true);
    });
});

// ====== processor：按 taskType 分派执行器 ======

describe('AgentTriggerProcessor 按 taskType 分派（Task 4.3 异步执行）', () => {
    async function buildProcessor(
        taskRepo: TaskRepoMock,
        notificationCreate: NotificationCreateMock,
    ): Promise<AgentTriggerProcessor> {
        const moduleRef = await Test.createTestingModule({
            providers: [
                AgentTriggerProcessor,
                { provide: getRepositoryToken(AgentTaskEntity), useValue: taskRepo },
                { provide: NotificationService, useValue: { create: notificationCreate } },
            ],
        }).compile();
        // llmRouter 为 @Optional 且未提供 → 走确定性降级路径（degraded=true）
        return moduleRef.get(AgentTriggerProcessor);
    }

    it('publish_failure_diagnostic → 分派诊断执行器：规则命中凭证失效 + 终态回写 completed + 通知归属人', async () => {
        const taskRepo = buildTaskRepo();
        taskRepo.findOne.mockResolvedValueOnce(buildTask({
            taskType: 'publish_failure_diagnostic',
            payload: { recordId: 'rec-9', contentId: 'c-9', platform: 'douyin', errorMessage: 'OAuth token expired (401 unauthorized)' },
        }));
        const notificationCreate = buildNotificationCreate();
        const processor = await buildProcessor(taskRepo, notificationCreate);

        const outcome = await processor.process(buildJob('task-001'));

        expect(outcome['taskId']).toBe('task-001');
        expect(outcome['status']).toBe('completed');
        // 分派正确性证明：kind 是诊断执行器独有产物（区别于 revision_advice / followup_reminder）
        const resultPayload = outcome['result'] as { kind: string; diagnosis: string; degraded: boolean };
        expect(resultPayload.kind).toBe('publish_diagnosis');
        expect(resultPayload.diagnosis).toContain('凭证失效');
        expect(resultPayload.degraded).toBe(true);
        // 终态回写：最后一次 save 为 completed 且结果落库
        const lastSaved = taskRepo.save.mock.calls[taskRepo.save.mock.calls.length - 1][0];
        expect(lastSaved.status).toBe('completed');
        expect(lastSaved.result).toEqual(expect.objectContaining({ kind: 'publish_diagnosis' }));
        // 通知归属人：type=agent_task，标题按任务类型映射
        expect(notificationCreate).toHaveBeenCalledTimes(1);
        expect(notificationCreate.mock.calls[0][0]).toBe('user-001');
        expect(notificationCreate.mock.calls[0][1]).toBe('agent_task');
        expect(notificationCreate.mock.calls[0][2]).toBe('智能体发布失败诊断');
    });

    it('review_reject_revision_advisor → 分派建议执行器：LLM 缺席降级为 3 条确定性建议', async () => {
        const taskRepo = buildTaskRepo();
        taskRepo.findOne.mockResolvedValueOnce(buildTask({
            triggerEvent: 'review.rejected',
            taskType: 'review_reject_revision_advisor',
            payload: { reviewId: 'rev-100', contentTitle: '爆款标题', rejectReason: '质量不达标', stage: 'first' },
        }));
        const processor = await buildProcessor(taskRepo, buildNotificationCreate());

        const outcome = await processor.process(buildJob('task-001'));

        expect(outcome['status']).toBe('completed');
        const resultPayload = outcome['result'] as { kind: string; suggestions: string[]; degraded: boolean };
        expect(resultPayload.kind).toBe('revision_advice');
        expect(resultPayload.suggestions).toHaveLength(3);
        expect(resultPayload.degraded).toBe(true);
    });

    it('未知 taskType → 任务落 failed 终态且不向队列抛错（失败语义已落库，避免无意义退避重放）', async () => {
        const taskRepo = buildTaskRepo();
        taskRepo.findOne.mockResolvedValueOnce(buildTask({ taskType: 'nonexistent_type' }));
        const notificationCreate = buildNotificationCreate();
        const processor = await buildProcessor(taskRepo, notificationCreate);

        const outcome = await processor.process(buildJob('task-001'));

        expect(outcome['status']).toBe('failed');
        expect(String(outcome['error'])).toContain('未知智能体任务类型');
        const lastSaved = taskRepo.save.mock.calls[taskRepo.save.mock.calls.length - 1][0];
        expect(lastSaved.status).toBe('failed');
        expect(lastSaved.errorMessage).toContain('未知智能体任务类型');
        expect(notificationCreate).not.toHaveBeenCalled();
    });
});
