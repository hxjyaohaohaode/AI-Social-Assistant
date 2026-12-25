/**
 * AI 创作工作室模块
 *
 * 设计意图：
 *   1. 作为 AI 生成中心的独立模块，对外暴露统一 RESTful 接口
 *   2. 依赖 AiModule 提供的底层 Provider（DeepSeek/即梦/可灵/TTS 等）
 *   3. 依赖 ApiKeysModule 提供的 API Key 管理能力
 *   4. 依赖 QueueModule（forwardRef）提供 QueueService，支持异步生成任务投递
 *   5. 注册 AiGenerationHistoryEntity + ApiProviderBalanceEntity 两个实体
 *   6. 注册 MIXCUT_QUEUE + AI_GENERATION_QUEUE 队列（BullModule 幂等注册）
 *
 * 模块边界：
 *   - AiModule：聚焦底层 Provider 能力（HTTP 调用、熔断、流式）
 *   - AiStudioModule：聚焦业务编排（生成入口、历史记录、余额查询）
 *
 * 循环依赖说明：
 *   - QueueModule 需要 AiStudioModule 提供 AiGenerationService 给 Processor
 *   - AiStudioModule 需要 QueueModule 提供 QueueService 给 Controller
 *   - 双方使用 forwardRef 打破循环，运行时 NestJS 会延迟解析依赖
 *
 * 信息时效：截至 2026-07-19
 */
import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HttpModule } from '@nestjs/axios';
import { BullModule } from '@nestjs/bullmq';
import { AiGenerationHistoryEntity } from './entities/ai-generation-history.entity';
import { ApiProviderBalanceEntity } from '../model-config/entities/api-provider-balance.entity';
import { AiModule } from '../ai/ai.module';
import { ApiKeysModule } from '../api-keys/api-keys.module';
import { QueueModule } from '../../queue/queue.module';
import { AiGenerationService } from './services/ai-generation.service';
import { AiHistoryService } from './services/ai-history.service';
import { ApiBalanceService } from './services/api-balance.service';
import { AiGenerationController } from './controllers/ai-generation.controller';
import { TtsController } from './controllers/tts.controller';
import { TtsProvider } from './providers/tts.provider';
import { MIXCUT_QUEUE, AI_GENERATION_QUEUE } from '../../queue/queue-names';

@Module({
    imports: [
        TypeOrmModule.forFeature([
            AiGenerationHistoryEntity,
            ApiProviderBalanceEntity,
        ]),
        HttpModule,
        BullModule.registerQueue(
            { name: MIXCUT_QUEUE },
            { name: AI_GENERATION_QUEUE },
        ),
        // 复用 AiModule 已注册的所有 Provider（DeepSeek/即梦V4/可灵V3/Edge/Doubao/MiniMax TTS）
        AiModule,
        ApiKeysModule,
        // QueueModule 提供 QueueService（用于异步生成任务投递与状态查询）
        // 使用 forwardRef 打破循环依赖
        forwardRef(() => QueueModule),
    ],
    controllers: [AiGenerationController, TtsController],
    providers: [
        AiGenerationService,
        AiHistoryService,
        ApiBalanceService,
        TtsProvider,
    ],
    exports: [
        AiGenerationService,
        AiHistoryService,
        ApiBalanceService,
        TtsProvider,
    ],
})
export class AiStudioModule { }
