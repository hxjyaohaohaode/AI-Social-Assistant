import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BullModule } from '@nestjs/bullmq';
import { SchedulerService } from './scheduler.service';
import { CollectionScheduler } from './tasks/collection-scheduler';
import { TokenRefreshScheduler } from './tasks/token-refresh-scheduler';
import { ReportScheduler } from './tasks/report-scheduler';
import { HealthCheckScheduler } from './tasks/health-check-scheduler';
import { PublishScheduler } from './publish-scheduler';
// Cookie 校准调度器：高频每小时 + 低频每日，对比 OAuth vs Cookie 数据
import { CookieCalibrationScheduler } from './tasks/cookie-calibration-scheduler';
import { CollectionTaskEntity } from '../collection/entities/collection-task.entity';
import { PlatformAccountEntity } from '../matrix/entities/platform-account.entity';
import { PublishRecordEntity } from '../publish/entities/publish-record.entity';
// Cookie 桥接层：提供 PublishRecordEntity(cookie-bridge) + TaskDispatcherService
import { PublishRecordEntity as CookiePublishRecordEntity } from '../cookie-bridge/entities/publish-record.entity';
import { CookieBridgeModule } from '../cookie-bridge/cookie-bridge.module';
import { PUBLISH_QUEUE } from '../../queue/queue-names';
import { CollectionModule } from '../collection/collection.module';
import { MatrixModule } from '../matrix/matrix.module';
import { AnalyticsModule } from '../analytics/analytics.module';
import { NotificationModule } from '../notification/notification.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      CollectionTaskEntity,
      PlatformAccountEntity,
      PublishRecordEntity,
      // Cookie 桥接层的发布记录实体（校准调度器查询此表）
      CookiePublishRecordEntity,
    ]),
    BullModule.registerQueue({ name: PUBLISH_QUEUE }),
    CollectionModule,
    MatrixModule,
    AnalyticsModule,
    NotificationModule,
    // Cookie 桥接层：CookieCalibrationScheduler 通过 TaskDispatcherService 触发校准
    CookieBridgeModule,
  ],
  providers: [
    SchedulerService,
    CollectionScheduler,
    TokenRefreshScheduler,
    ReportScheduler,
    HealthCheckScheduler,
    PublishScheduler,
    // Cookie 校准调度器：发布后 24h 内每小时校准 + 24h 后每日校准
    CookieCalibrationScheduler,
  ],
  exports: [SchedulerService],
})
export class SchedulerModule {}
