import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CollectionTaskEntity } from '../../collection/entities/collection-task.entity';
import { CollectionService } from '../../collection/services/collection.service';
import { DistributedLockService } from '../../../common/lock/distributed-lock.service';

@Injectable()
export class CollectionScheduler {
  private readonly logger = new Logger(CollectionScheduler.name);

  constructor(
    @InjectRepository(CollectionTaskEntity)
    private readonly taskRepo: Repository<CollectionTaskEntity>,
    private readonly collectionService: CollectionService,
    private readonly distributedLock: DistributedLockService,
  ) {}

  /**
   * P1：定时采集为写操作型任务，切换到 withLockStrict（fail-closed）——
   * Redis 异常时拒绝执行，避免多实例重复触发采集。
   */
  @Cron(CronExpression.EVERY_HOUR)
  async runScheduledCollections(): Promise<void> {
    this.logger.log('执行定时采集任务');
    try {
      const result = await this.distributedLock.withLockStrict(
        'cron:collection',
        () => this.runOnce(),
      );
      if (result === null) {
        this.logger.debug('定时采集锁被占用 跳过本次执行');
      }
    } catch (err) {
      this.logger.error(`定时采集因 Redis 异常被拒绝(fail-closed): ${(err as Error).message}`);
    }
  }

  /** 采集逻辑本体（受 cron:collection 锁保护） */
  private async runOnce(): Promise<void> {
    try {
      const tasks = await this.taskRepo.find({
        where: { isEnabled: true, scheduleCron: '0 * * * *' },
      });
      for (const task of tasks) {
        try {
          await this.collectionService.executeCollection(task.id);
        } catch (error) {
          this.logger.error(`采集任务 ${task.id} 失败: ${(error as Error).message}`);
        }
      }
    } catch (error) {
      this.logger.error(`定时采集异常: ${(error as Error).message}`, (error as Error).stack);
    }
  }
}
