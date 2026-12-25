import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BullModule } from '@nestjs/bullmq';
import { AgentTaskEntity } from './agent-task.entity';
import { AgentTriggerService } from './agent-trigger.service';
import { AgentTriggerProcessor } from './agent-trigger.processor';
import { AiModule } from '../../ai/ai.module';
import { NotificationModule } from '../../notification/notification.module';
import { AGENT_TRIGGER_QUEUE } from '../../../queue/queue-names';

/**
 * 智能体任务触发模块（Task 4.3 loop→agent 方向）
 *
 * 设计意图：
 * - 独立小模块：闭环业务模块（review/conversion-tracking/queue）import 本模块获得
 *   AgentTriggerService.dispatch，本模块不反向依赖任何闭环业务模块（无循环依赖）
 * - 任务记录（sprite_agent_tasks）+ 队列（agent-trigger）+ 处理器三位一体，
 *   LLM 经 AiModule、通知经 NotificationModule（既有基建，零新依赖）
 *
 * 信息时效：截至 2026-08-14
 */
@Module({
    imports: [
        TypeOrmModule.forFeature([AgentTaskEntity]),
        BullModule.registerQueue({ name: AGENT_TRIGGER_QUEUE }),
        AiModule,
        NotificationModule,
    ],
    providers: [AgentTriggerService, AgentTriggerProcessor],
    exports: [AgentTriggerService],
})
export class AgentTriggerModule { }