import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LeadEntity } from './lead.entity';
import { LeadEngineController } from './lead-engine.controller';
import { LeadEngineService } from './lead-engine.service';
import { AutoLeadCaptureService } from './services/auto-lead-capture.service';
import { LeadAggregationService } from './services/lead-aggregation.service';
import { LeadScoringService } from './services/lead-scoring.service';
import { LeadAutoConversionService } from './services/lead-auto-conversion.service';
import { LeadCollectionService } from './services/lead-collection.service';
import { LeadBatchService } from './services/lead-batch.service';
import { AiModule } from '../ai/ai.module';
import { CustomerFollowupModule } from '../customer-followup/customer-followup.module';
import { NotificationModule } from '../notification/notification.module';

/**
 * 线索引擎模块
 *
 * 设计意图：
 *   原 follow-up 模块已合并入 customer-followup，本模块改用 CustomerFollowupModule
 *   提供的 CustomerFollowupService.createTask 完成线索→跟进任务的衔接。
 *
 * 信息时效：截至 2026-07-18
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([LeadEntity]),
    AiModule,
    CustomerFollowupModule,
    NotificationModule,
  ],
  controllers: [LeadEngineController],
  providers: [
    LeadEngineService,
    AutoLeadCaptureService,
    LeadAggregationService,
    LeadScoringService,
    LeadAutoConversionService,
    // Task 19.1 + 19.3 新增：线索采集与自动分配服务
    LeadCollectionService,
    LeadBatchService,
  ],
  exports: [
    LeadEngineService,
    AutoLeadCaptureService,
    LeadAggregationService,
    LeadScoringService,
    LeadAutoConversionService,
    LeadCollectionService,
  ],
})
export class LeadEngineModule { }
