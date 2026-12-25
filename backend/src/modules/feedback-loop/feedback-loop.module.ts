import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HttpModule } from '@nestjs/axios';
import { ScheduleModule } from '@nestjs/schedule';
import { FeedbackLoopService } from './feedback-loop.service';
import { FeedbackLoopController } from './feedback-loop.controller';
import { ContentEntity } from '../content/entities/content.entity';
import { ContentStatEntity } from '../content/entities/content-stat.entity';
import { PublishRecordEntity } from '../publish/entities/publish-record.entity';
import { PlatformAccountEntity } from '../matrix/entities/platform-account.entity';
import { TopicEntity } from '../topic-planner/topic.entity';
import { MatrixModule } from '../matrix/matrix.module';
import { AiModule } from '../ai/ai.module';
import { NotificationModule } from '../notification/notification.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([ContentEntity, ContentStatEntity, PublishRecordEntity, PlatformAccountEntity, TopicEntity]),
    HttpModule,
    ScheduleModule,
    MatrixModule,
    AiModule,
    NotificationModule,
  ],
  controllers: [FeedbackLoopController],
  providers: [FeedbackLoopService],
  exports: [FeedbackLoopService],
})
export class FeedbackLoopModule {}
