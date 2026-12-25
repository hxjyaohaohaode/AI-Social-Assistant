﻿import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HttpModule } from '@nestjs/axios';
import { BullModule } from '@nestjs/bullmq';
import { AiController } from './ai.controller';
import { LLMRouterService } from './services/llm-router.service';
import { CopywritingService } from './services/copywriting.service';
import { ImageGenerationService } from './services/image-generation.service';
import { VideoGenerationService } from './services/video-generation.service';
import { SuggestionService } from './services/suggestion.service';
import { TtsService } from './services/tts.service';
import { VideoPostProcessingService } from './services/video-postprocessing.service';
import { VideoPipelineService } from './services/video-pipeline.service';
import { AiTaskEntity } from './entities/ai-task.entity';
import { ApiKeysModule } from '../api-keys/api-keys.module';
import { ModelConfigModule } from '../model-config/model-config.module';
import { CollectionModule } from '../collection/collection.module';
import { CollectionService } from '../collection/services/collection.service';
import { AI_GENERATION_QUEUE } from '../../queue/queue-names';

// 旧版 Provider（保留以维持向后兼容，由 ImageGenerationService / VideoGenerationService 直接注入）
import { DeepSeekProvider } from './providers/deepseek.provider';
import { MiMoProvider } from './providers/mimo.provider';
import { KlingProvider } from './providers/kling.provider';
import { TongyiWanxiangProvider } from './providers/tongyi-wanxiang.provider';
import { JimengProvider } from './providers/jimeng.provider';

// 新版 LLM Provider（由 LLMRouterService 注入，多维智能路由 + 故障切换）
import { DeepSeekV4Provider } from './providers/deepseek-v4.provider';
import { DoubaoProvider } from './providers/doubao.provider';
import { KimiProvider } from './providers/kimi.provider';
import { QwenProvider } from './providers/qwen.provider';
import { GlmProvider } from './providers/glm.provider';
import { SparkProvider } from './providers/spark.provider';
import { HunyuanProvider } from './providers/hunyuan.provider';
import { ErnieProvider } from './providers/ernie.provider';
import { MiniMaxProvider } from './providers/minimax.provider';

// 新版视觉多模态 Provider（图像理解，由 LLMRouterService.vision 调用）
import { GlmVisionProvider } from './providers/glm-vision.provider';
import { QwenVisionProvider } from './providers/qwen-vision.provider';
import { DoubaoVisionProvider } from './providers/doubao-vision.provider';

// 新版图像生成 Provider（文生图）
import { JimengV4Provider } from './providers/jimeng-v4.provider';
import { TongyiWanxiangV2Provider } from './providers/tongyi-wanxiang-v2.provider';
import { HunyuanImageProvider } from './providers/hunyuan-image.provider';
import { OmniHumanProvider } from './providers/omnihuman.provider';

// 新版视频生成 Provider（文生视频 / 图生视频）
import { KlingV3Provider } from './providers/kling-v3.provider';
import { ViduProvider } from './providers/vidu.provider';

// 新版 TTS Provider（语音合成）
import { EdgeTtsProvider } from './providers/edge-tts.provider';
import { DoubaoTtsProvider } from './providers/doubao-tts.provider';
import { MiniMaxT2AProvider } from './providers/minimax-t2a.provider';

// 新版 ASR Provider（语音识别）
import { ParaformerProvider } from './providers/paraformer.provider';
import { WhisperProvider } from './providers/whisper.provider';

@Module({
  imports: [
    TypeOrmModule.forFeature([AiTaskEntity]),
    // P1：全局默认 HTTP 超时 30s（图像/视频提交级别）。个别调用按需覆盖：
    // LLM 文本生成 60s、轮询查询 15s（见各 provider 的 axios config）。
    // 原先未配置 timeout，axios 默认无限等待，慢/挂起的上游会拖垮事件循环与队列消费。
    HttpModule.register({ timeout: 30000 }),
    ApiKeysModule,
    // 模型配置中心：提供路由策略、故障切换、成本看板、配额管理、调用日志
    // 设计意图：AiModule 单向导入 ModelConfigModule，避免循环依赖
    ModelConfigModule,
    // 数据采集模块：提供 findContentById 供 CopywritingService 解析 hotspotId（Task 14 SubTask 14.2）
    // 循环依赖：CollectionModule 反向依赖 AiModule，使用 forwardRef() 打破编译期循环
    forwardRef(() => CollectionModule),
    // 注册 ai-generation 队列供 AiController 投递任务
    // 设计意图：将耗时的文案/图片/视频生成异步化，避免阻塞 HTTP 请求
    BullModule.registerQueue({ name: AI_GENERATION_QUEUE }),
  ],
  controllers: [AiController],
  providers: [
    // 业务服务
    LLMRouterService,
    CopywritingService,
    ImageGenerationService,
    VideoGenerationService,
    SuggestionService,
    TtsService,
    VideoPostProcessingService,
    VideoPipelineService,
    // Task 14 SubTask 14.2：将 CollectionService 通过字符串 token 注入到 CopywritingService
    // 设计意图：避免 CopywritingService 直接依赖 CollectionService 类型造成编译期耦合，
    // 使用 token + useExisting 让 CollectionService 同时以 'CollectionServiceToken' 名字对外可用
    {
      provide: 'CollectionServiceToken',
      useExisting: CollectionService,
    },

    // 旧版 Provider（向后兼容）
    DeepSeekProvider,
    MiMoProvider,
    KlingProvider,
    TongyiWanxiangProvider,
    JimengProvider,

    // 新版 LLM Provider
    DeepSeekV4Provider,
    DoubaoProvider,
    KimiProvider,
    QwenProvider,
    GlmProvider,
    SparkProvider,
    HunyuanProvider,
    ErnieProvider,
    MiniMaxProvider,

    // 新版视觉多模态 Provider
    GlmVisionProvider,
    QwenVisionProvider,
    DoubaoVisionProvider,

    // 新版图像生成 Provider
    JimengV4Provider,
    TongyiWanxiangV2Provider,
    HunyuanImageProvider,
    OmniHumanProvider,

    // 新版视频生成 Provider
    KlingV3Provider,
    ViduProvider,

    // 新版 TTS Provider
    EdgeTtsProvider,
    DoubaoTtsProvider,
    MiniMaxT2AProvider,

    // 新版 ASR Provider
    ParaformerProvider,
    WhisperProvider,
  ],
  exports: [
    // 业务服务
    LLMRouterService,
    CopywritingService,
    SuggestionService,
    ImageGenerationService,
    VideoGenerationService,
    TtsService,
    VideoPostProcessingService,
    VideoPipelineService,

    // 旧版 Provider
    DeepSeekProvider,
    MiMoProvider,
    KlingProvider,
    TongyiWanxiangProvider,
    JimengProvider,

    // 新版 LLM Provider
    DeepSeekV4Provider,
    DoubaoProvider,
    KimiProvider,
    QwenProvider,
    GlmProvider,
    SparkProvider,
    HunyuanProvider,
    ErnieProvider,
    MiniMaxProvider,

    // 新版视觉多模态 Provider
    GlmVisionProvider,
    QwenVisionProvider,
    DoubaoVisionProvider,

    // 新版图像生成 Provider
    JimengV4Provider,
    TongyiWanxiangV2Provider,
    HunyuanImageProvider,
    OmniHumanProvider,

    // 新版视频生成 Provider
    KlingV3Provider,
    ViduProvider,

    // 新版 TTS Provider
    EdgeTtsProvider,
    DoubaoTtsProvider,
    MiniMaxT2AProvider,

    // 新版 ASR Provider
    ParaformerProvider,
    WhisperProvider,
  ],
})
export class AiModule { }
