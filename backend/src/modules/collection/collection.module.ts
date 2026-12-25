import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HttpModule } from '@nestjs/axios';
import { CollectionController } from './collection.controller';
import { CollectionService } from './services/collection.service';
import { CozeClientService } from './services/coze-client.service';
import { CompetitorAnalysisService } from './services/competitor-analysis.service';
import { DouyinApiCollectorService } from './services/douyin-api-collector.service';
import { CollectionTaskEntity } from './entities/collection-task.entity';
import { CollectedContentEntity } from './entities/collected-content.entity';
import { AiModule } from '../ai/ai.module';
import { NotificationModule } from '../notification/notification.module';

/**
 * CollectionModule — 数据采集模块。
 *
 * 循环依赖说明（截至 2026-07-18）：
 * - AiModule ↔ CollectionModule 双向依赖
 * - 根因：CopywritingService 通过 'CollectionServiceToken' 注入 CollectionService（解析 hotspotId）
 *         而 CollectionModule 又依赖 AiModule 的 LLM 路由能力
 * - 修复：本模块对 AiModule 的导入使用 forwardRef()
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([CollectionTaskEntity, CollectedContentEntity]),
    HttpModule,
    forwardRef(() => AiModule),
    NotificationModule,
  ],
  controllers: [CollectionController],
  providers: [
    CollectionService,
    CozeClientService,
    CompetitorAnalysisService,
    DouyinApiCollectorService,
  ],
  exports: [CollectionService, CozeClientService, DouyinApiCollectorService],
})
export class CollectionModule { }
