import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ContentController } from './content.controller';
import { ContentService } from './content.service';
import { ContentFeedbackService } from './services/content-feedback.service';
import { ContentAggregateService } from './services/content-aggregate.service';
import { ContentBatchService } from './services/content-batch.service';
import { PublishRecordEntity } from '../publish/entities/publish-record.entity';
import { TopicEntity } from '../topic-planner/topic.entity';
import { ContentEntity } from './entities/content.entity';
import { ContentVersionEntity } from './entities/content-version.entity';
import { ContentStatEntity } from './entities/content-stat.entity';
import { ContentReviewEntity } from './entities/content-review.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ContentEntity,
      ContentVersionEntity,
      ContentStatEntity,
      ContentReviewEntity,
      PublishRecordEntity,
      // Task 4.1 主闭环：选题 → 创作跳，create 回写选题状态需要 TopicEntity 仓库
      TopicEntity,
          ]),
  ],
  controllers: [ContentController],
  providers: [ContentService, ContentFeedbackService, ContentAggregateService, ContentBatchService],
  exports: [ContentService, ContentFeedbackService],
})
export class ContentModule { }
