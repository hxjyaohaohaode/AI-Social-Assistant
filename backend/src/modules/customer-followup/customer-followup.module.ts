import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CustomerEntity } from './entities/customer.entity';
import { LeadEntity } from '../lead-engine/lead.entity';
import { FollowupTaskEntity } from './entities/followup-task.entity';
import { CommunicationRecordEntity } from './entities/communication-record.entity';
import { CustomerFollowupController } from './customer-followup.controller';
import { CustomerFollowupService } from './customer-followup.service';
import { FollowupTaskManagerService } from './services/followup-task-manager.service';
import { CommunicationService } from './services/communication.service';
import { ScriptGenerationService } from './services/script-generation.service';
import { AiModule } from '../ai/ai.module';
import { NotificationModule } from '../notification/notification.module';

/**
 * 客户跟进模块
 *
 * 设计意图：
 *   1. 与 follow-up 模块并存，互不依赖
 *   2. 通过 AiModule 引入 LLMRouterService 用于话术生成
 *   3. 三个子 Service 分担职责，主 Service 仅做编排
 *   4. 引入 NotificationModule 用于推送跟进任务到期提醒（WebSocket）
 *
 * 信息时效：截至 2026-07-18
 */
@Module({
    imports: [
        TypeOrmModule.forFeature([
            CustomerEntity,
            FollowupTaskEntity,
            CommunicationRecordEntity,
            // Task 4.2：跟进任务完成后回写线索状态（仅实体级依赖，无服务循环）
            LeadEntity,
        ]),
        AiModule,
        NotificationModule,
    ],
    controllers: [CustomerFollowupController],
    providers: [
        CustomerFollowupService,
        FollowupTaskManagerService,
        CommunicationService,
        ScriptGenerationService,
    ],
    exports: [CustomerFollowupService],
})
export class CustomerFollowupModule { }
