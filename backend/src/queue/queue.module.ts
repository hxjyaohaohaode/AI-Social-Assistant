/**
 * 队列模块 — 注册 BullMQ 队列与处理器
 *
 * 设计意图：
 *   1. 注册 5 个核心队列：AI 生成 / 发布 / 发布重发（publish-retry，Task 3.2 兜底链末步）/ 采集 / 混剪
 *   2. 提供 QueueService：统一任务投递与状态查询入口
 *   3. 处理器依赖关系：
 *      - AiGenerationProcessor → AiStudioModule（提供 AiGenerationService）
 *      - AiGenerationProcessor → RealtimeModule（@Global，提供 RealtimeService）
 *      - PublishFallbackService/PublishRetryProcessor → CookieBridgeModule（Task 3.2 兜底矩阵链）
 *      - 其他处理器保持原有依赖不变
 *   4. 导出 QueueService：供 Controller 调用 addAiGenerationJob / getJobStatus
 *
 * 信息时效：截至 2026-08-14
 */
import { Module, forwardRef } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HttpModule } from '@nestjs/axios';
import { AiTaskEntity } from '../modules/ai/entities/ai-task.entity';
import { PublishRecordEntity } from '../modules/publish/entities/publish-record.entity';
import { AiModule } from '../modules/ai/ai.module';
import { ContentModule } from '../modules/content/content.module';
import { MatrixModule } from '../modules/matrix/matrix.module';
import { CollectionModule } from '../modules/collection/collection.module';
import { NotificationModule } from '../modules/notification/notification.module';
import { AssetsModule } from '../modules/assets/assets.module';
import { TopicPlannerModule } from '../modules/topic-planner/topic-planner.module';
import { AiStudioModule } from '../modules/ai-studio/ai-studio.module';
// Cookie 桥接层模块：提供 TaskDispatcherService + FallbackStrategyService
// 用于 PublishProcessor 在 OAuth 发布失败时触发 Cookie 降级（智能分级降级策略）
import { CookieBridgeModule } from '../modules/cookie-bridge/cookie-bridge.module';
import { PublishProcessor } from './processors/publish.processor';
import { AiGenerationProcessor } from './processors/ai-generation.processor';
import { CollectionProcessor } from './processors/collection.processor';
import { MixcutProcessor } from './processors/mixcut.processor';
import { QueueService } from './queue.service';
// PublishFallbackService：PUBLISH_CHANNEL 层兜底矩阵接入（Task 3.2）
import { PublishFallbackService } from './publish-fallback.service';
import { PublishRetryProcessor } from './processors/publish-retry.processor';
import {
  AI_GENERATION_QUEUE,
  PUBLISH_QUEUE,
  PUBLISH_RETRY_QUEUE,
  COLLECTION_QUEUE,
  MIXCUT_QUEUE,
} from './queue-names';

@Module({
  imports: [
    TypeOrmModule.forFeature([AiTaskEntity, PublishRecordEntity]),
    HttpModule,
    AiModule,
    ContentModule,
    MatrixModule,
    CollectionModule,
    NotificationModule,
    AssetsModule,
    TopicPlannerModule,
    // AiStudioModule 提供 AiGenerationService（AiGenerationProcessor 依赖）
    // 使用 forwardRef 打破循环依赖：AiStudioModule 也需要 QueueModule 的 QueueService
    forwardRef(() => AiStudioModule),
    // Cookie 桥接层：提供 TaskDispatcherService（Cookie 降级通道）+ SpawnRunnerService（spawn 直发通道）
    // 供 PublishFallbackService 兜底链使用（Task 3.2 起 Cookie 降级判定统一走 PUBLISH_CHANNEL 矩阵）
    CookieBridgeModule,
    BullModule.registerQueue(
      { name: AI_GENERATION_QUEUE },
      { name: PUBLISH_QUEUE },
      { name: PUBLISH_RETRY_QUEUE },
      { name: COLLECTION_QUEUE },
      { name: MIXCUT_QUEUE },
    ),
  ],
  providers: [
    PublishProcessor,
    // PUBLISH_CHANNEL 层兜底矩阵（Task 3.2）：注册策略 + 四通道执行
    PublishFallbackService,
    // publish-retry 队列消费者（兜底链最后一步）：指数退避重试 + 最终失败告警
    PublishRetryProcessor,
    AiGenerationProcessor,
    CollectionProcessor,
    MixcutProcessor,
    QueueService,
  ],
  exports: [
    BullModule,
    PublishProcessor,
    PublishFallbackService,
    AiGenerationProcessor,
    CollectionProcessor,
    MixcutProcessor,
    QueueService,
  ],
})
export class QueueModule { }
