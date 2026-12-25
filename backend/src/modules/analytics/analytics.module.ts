import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';
import { AnalyticsAdvancedService } from './analytics-advanced.service';
import { ReportGeneratorService } from './report-generator.service';
import { AnalyticsSyncService } from './analytics-sync.service';
import { RealtimeMonitorService } from './realtime-monitor.service';
import { AlertService } from './alert.service';
import { DataTrackingScheduler } from './data-tracking.scheduler';
import { InsightsService } from './insights.service';
import { DashboardMetricsService } from './dashboard-metrics.service';
import { LeadEntity } from '../lead-engine/lead.entity';
import { ModelCallLogEntity } from '../model-config/entities/model-call-log.entity';
import { ContentEntity } from '../content/entities/content.entity';
import { ContentStatEntity } from '../content/entities/content-stat.entity';
import { PublishRecordEntity } from '../publish/entities/publish-record.entity';
import { PlatformAccountEntity } from '../matrix/entities/platform-account.entity';
import { AnalyticsSyncLogEntity } from './analytics-sync-log.entity';
import { AnalyticsAlertRuleEntity } from './analytics-alert-rule.entity';
import { AnalyticsAlertEventEntity } from './analytics-alert-event.entity';
import { DataTrackingRecordEntity } from './data-tracking-record.entity';
import { AiModule } from '../ai/ai.module';
import { NotificationModule } from '../notification/notification.module';
import { TopicPlannerModule } from '../topic-planner/topic-planner.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ContentEntity,
      ContentStatEntity,
      PublishRecordEntity,
      PlatformAccountEntity,
      AnalyticsSyncLogEntity,
      AnalyticsAlertRuleEntity,
      AnalyticsAlertEventEntity,
      DataTrackingRecordEntity,
      LeadEntity,
      ModelCallLogEntity,
    ]),
    AiModule,
    NotificationModule,
    // TopicPlannerModule 单向导入：InsightsService 生成洞察后调用 TopicPlannerService 创建选题
    // 设计意图：避免循环依赖（TopicPlannerModule 不反向导入 AnalyticsModule）
    TopicPlannerModule,
  ],
  controllers: [AnalyticsController],
  providers: [
    AnalyticsService,
    AnalyticsAdvancedService,
    ReportGeneratorService,
    AnalyticsSyncService,
    RealtimeMonitorService,
    AlertService,
    DataTrackingScheduler,
    InsightsService,
    DashboardMetricsService,
  ],
  exports: [AnalyticsService, AnalyticsAdvancedService, ReportGeneratorService, AnalyticsSyncService, InsightsService],
})
export class AnalyticsModule { }
