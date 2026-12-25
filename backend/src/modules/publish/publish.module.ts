import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BullModule } from '@nestjs/bullmq';
import { PUBLISH_QUEUE } from '../../queue/queue-names';
import { PublishController } from './publish.controller';
import { PublishService } from './publish.service';
import { ContentCheckService } from './content-check.service';
import { PublishRecordEntity } from './entities/publish-record.entity';
import { PlatformAccountEntity } from '../matrix/entities/platform-account.entity';
import { ContentEntity } from '../content/entities/content.entity';
import { MatrixModule } from '../matrix/matrix.module';
import { ContentModule } from '../content/content.module';
import { QueueDepthModule } from '../../common/queue/queue-depth.module';
import { AnalyticsModule } from '../analytics/analytics.module';

@Module({
  imports: [
    // 2026-08-22：PublishController 归属校验需要查询内容归属（createdBy）
    TypeOrmModule.forFeature([PublishRecordEntity, PlatformAccountEntity, ContentEntity]),
    BullModule.registerQueue({ name: PUBLISH_QUEUE }),
    MatrixModule,
    ContentModule,
    QueueDepthModule,
    // AnalyticsModule 单向导入：发布成功后调用 AnalyticsService.createTrackingRecord 创建追踪记录
    // 设计意图：实现 Task 7.1「发布→数据追踪」链路打通
    AnalyticsModule,
  ],
  controllers: [PublishController],
  providers: [PublishService, ContentCheckService],
  exports: [PublishService],
})
export class PublishModule { }
