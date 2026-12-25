import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectQueue } from '@nestjs/bullmq';
import { Repository } from 'typeorm';
import { Queue } from 'bullmq';
import { AgentTaskEntity } from './agent-task.entity';
import {
    CLOSED_LOOP_AGENT_TRIGGERS,
    ClosedLoopAgentEvent,
    ClosedLoopAgentTriggerPayload,
} from './closed-loop-agent-triggers';
import { AGENT_TRIGGER_QUEUE } from '../../../queue/queue-names';

/**
 * 智能体任务触发服务（Task 4.3 loop→agent 方向入口）
 *
 * 设计意图：
 * - 闭环业务服务（review/publish/conversion）在关键路径调用 dispatch(event, payload)，
 *   本服务查 CLOSED_LOOP_AGENT_TRIGGERS 映射 → 落 AgentTaskEntity → 入 AGENT_TRIGGER_QUEUE
 * - 幂等：dedupeKey = `event:资源ID`，同资源存在 pending/running 任务时跳过（防事件风暴）
 * - 故障隔离：dispatch 全程 try/catch，任何失败仅记日志、绝不影响闭环主业务
 *   （智能体任务是增值动作，闭环事务语义不因智能体不可用而回滚）
 * - 未配置的事件静默跳过（debug 日志），业务侧无需感知映射表内容
 *
 * 信息时效：截至 2026-08-14
 */
@Injectable()
export class AgentTriggerService {
    private readonly logger = new Logger(AgentTriggerService.name);

    constructor(
        @InjectRepository(AgentTaskEntity)
        private readonly taskRepo: Repository<AgentTaskEntity>,
        @InjectQueue(AGENT_TRIGGER_QUEUE)
        private readonly triggerQueue: Queue,
    ) { }

    /**
     * 派发闭环事件 → 智能体任务（唯一入口）。
     * 返回创建的任务记录；事件未配置或幂等跳过时返回 null。失败不抛错。
     */
    async dispatch(
        event: ClosedLoopAgentEvent | string,
        payload: ClosedLoopAgentTriggerPayload,
    ): Promise<AgentTaskEntity | null> {
        try {
            const config = CLOSED_LOOP_AGENT_TRIGGERS[event as ClosedLoopAgentEvent];
            if (!config) {
                this.logger.debug(`闭环事件未配置智能体任务映射，跳过: ${event}`);
                return null;
            }

            const dedupeKey = this.buildDedupeKey(event, config.dedupeField, payload);
            if (dedupeKey) {
                const unsettled = await this.taskRepo.findOne({
                    where: [
                        { dedupeKey, status: 'pending' },
                        { dedupeKey, status: 'running' },
                    ],
                });
                if (unsettled) {
                    this.logger.debug(`智能体任务去重跳过（${unsettled.status}）: ${dedupeKey}`);
                    return null;
                }
            }

            const entity = this.taskRepo.create({
                ownerId: payload.ownerId,
                triggerEvent: event,
                taskType: config.taskType,
                sourceModule: config.sourceModule,
                payload: payload as Record<string, unknown>,
                status: 'pending',
                dedupeKey,
            });
            const saved = await this.taskRepo.save(entity);

            await this.triggerQueue.add('agent-trigger', { taskId: saved.id }, {
                attempts: 3,
                backoff: { type: 'exponential', delay: 2000 },
                removeOnComplete: 100,
                removeOnFail: 500,
            });
            this.logger.log(
                `智能体任务已派发: taskId=${saved.id}, event=${event}, type=${config.taskType}, owner=${payload.ownerId}`,
            );
            return saved;
        } catch (err) {
            // 故障隔离铁律：智能体触发失败绝不影响闭环主业务
            this.logger.warn(
                `派发智能体任务失败（不影响主业务）: event=${event}, ${(err as Error).message}`,
            );
            return null;
        }
    }

    private buildDedupeKey(
        event: string,
        field: string,
        payload: ClosedLoopAgentTriggerPayload,
    ): string | null {
        const resourceId = payload[field];
        if (resourceId === undefined || resourceId === null || resourceId === '') {
            return null;
        }
        return `${event}:${String(resourceId)}`;
    }
}
