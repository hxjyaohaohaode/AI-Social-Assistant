import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Logger } from '@nestjs/common';
import { CollectionService } from '../../modules/collection/services/collection.service';
import { COLLECTION_QUEUE } from '../queue-names';

@Processor(COLLECTION_QUEUE)
export class CollectionProcessor extends WorkerHost {
  private readonly logger = new Logger(CollectionProcessor.name);

  constructor(private readonly collectionService: CollectionService) {
    super();
  }

  async process(job: Job<Record<string, unknown>>): Promise<Record<string, unknown>> {
    const { taskId } = job.data;
    this.logger.log(`处理采集任务: taskId=${taskId}`);

    try {
      const result = await this.collectionService.executeCollection(taskId as string);
      return result;
    } catch (error) {
      this.logger.error(`采集任务失败: ${(error as Error).message}`);
      throw error;
    }
  }
}
