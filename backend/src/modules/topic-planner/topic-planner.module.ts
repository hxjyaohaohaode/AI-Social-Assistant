import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BullModule } from '@nestjs/bullmq';
import { TopicEntity } from './topic.entity';
import { ViralAnalysisEntity } from './entities/viral-analysis.entity';
import { MixcutTaskEntity } from './entities/mixcut.entity';
import { CollectedContentEntity } from '../collection/entities/collected-content.entity';
import { TopicPlannerService } from './topic-planner.service';
import { ViralAnalyzerService } from './services/viral-analyzer.service';
import { MixcutService } from './services/mixcut.service';
import { TopicPlannerController } from './topic-planner.controller';
import { AiModule } from '../ai/ai.module';
import { AssetsModule } from '../assets/assets.module';
import { QueueDepthModule } from '../../common/queue/queue-depth.module';
import { MIXCUT_QUEUE } from '../../queue/queue-names';

/**
 * 选题规划模块（合并了 viral-replicator 与 mixcut 模块）
 *
 * 设计意图：
 *   原 viral-replicator（爆款复刻）与 mixcut（智能混剪）作为独立模块存在时，
 *   与选题规划的关联通过 viralAnalysisId 字段跨模块引用，导致模块边界割裂。
 *   现将两者合并到 topic-planner：
 *     - ViralAnalyzerService：作为"选题参考工具"，分析爆款结构供选题推荐引用
 *     - MixcutService：作为"内容创作工具"，将选题落地为可发布的视频内容
 *
 * 依赖关系：
 *   - AiModule: 提供 LLMRouterService（选题推荐 + 爆款分析）、KlingProvider/JimengProvider/TongyiWanxiangProvider/VideoPostProcessingService（混剪视频生成）
 *   - AssetsModule: 提供 AssetsService（混剪素材查询）
 *   - QueueDepthModule: 提供 QueueDepthGuardService（混剪入队前队列深度检查）
 *   - BullModule.registerQueue(MIXCUT_QUEUE): 注册混剪队列供 MixcutService 注入
 *
 * 注册 CollectedContentEntity：
 *   Task 11「基于热点生成选题」需要在 TopicPlannerService 中批量查询采集内容（In 操作），
 *   直接在本模块注册 Repo，避免对 CollectionService 做 N+1 调用。
 *
 * 导出 MixcutService：
 *   MixcutProcessor（位于 QueueModule）需要注入 MixcutService 来更新任务进度和保存结果，
 *   因此本模块 export MixcutService 供 QueueModule 导入使用。
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      TopicEntity,
      ViralAnalysisEntity,
      MixcutTaskEntity,
      CollectedContentEntity,
    ]),
    BullModule.registerQueue({ name: MIXCUT_QUEUE }),
    AiModule,
    AssetsModule,
    QueueDepthModule,
  ],
  controllers: [TopicPlannerController],
  providers: [TopicPlannerService, ViralAnalyzerService, MixcutService],
  exports: [TopicPlannerService, ViralAnalyzerService, MixcutService],
})
export class TopicPlannerModule { }
