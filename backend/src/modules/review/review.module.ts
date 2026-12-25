import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ReviewTaskEntity } from './review-task.entity';
import { ContentEntity } from '../content/entities/content.entity';
import { ReviewService } from './review.service';
import { ReviewController } from './review.controller';
import { AiModule } from '../ai/ai.module';
import { NotificationModule } from '../notification/notification.module';

/**
 * 审核质检模块
 *
 * 依赖关系：
 * - AiModule: 提供 LLMRouterService 用于 AI 自动初审
 * - NotificationModule: 提供 NotificationService 用于审核结果（通过/驳回）通知创作者
 *   Task 16.3 分级审核流程要求：终审通过或任一阶段驳回时，必须推送通知给创作者
 */
@Module({
  imports: [
    // Task 4.1 主闭环：审核状态机回写内容状态投影（pending_review/draft）需要 ContentEntity 仓库
    TypeOrmModule.forFeature([ReviewTaskEntity, ContentEntity]),
    AiModule,
    NotificationModule,
  ],
  controllers: [ReviewController],
  providers: [ReviewService],
  exports: [ReviewService],
})
export class ReviewModule {}
