import { Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Cron } from '@nestjs/schedule';
import { Queue } from 'bullmq';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThanOrEqual } from 'typeorm';
import { PublishRecordEntity } from '../publish/entities/publish-record.entity';
import { PUBLISH_QUEUE } from '../../queue/queue-names';
import { DistributedLockService } from '../../common/lock/distributed-lock.service';

/** publishing 状态的执行超时窗口（小时）：超过即判定执行器丢失 */
const PUBLISHING_TIMEOUT_HOURS = 2;

@Injectable()
export class PublishScheduler {
  private readonly logger = new Logger(PublishScheduler.name);

  constructor(
    @InjectRepository(PublishRecordEntity)
    private readonly recordRepo: Repository<PublishRecordEntity>,
    @InjectQueue(PUBLISH_QUEUE)
    private readonly publishQueue: Queue,
    private readonly distributedLock: DistributedLockService,
  ) { }

  /**
   * 每分钟扫描一次，将到期的定时发布任务加入队列
   * 使用分布式锁（严格版）防止多实例并发执行同一调度：
   * - Redis 异常时抛错（fail-closed），绝不无锁扫描导致重复入队
   * - 锁被占用时跳过本次执行
   * - 看门狗在扫描耗时超过 TTL 时自动续期
   */
  @Cron('*/1 * * * *')
  async processScheduledPublishes(): Promise<void> {
    const lockKey = 'publish-scheduler:lock';
    let result: void | null;
    try {
      result = await this.distributedLock.withLockStrict(lockKey, async () => {
        await this.scanScheduledPublishes();
      });
    } catch (err) {
      // fail-closed：Redis 不可用被拒绝执行，此处仅告警不重试（下一分钟 cron 自然重试）
      this.logger.error(`定时发布调度因 Redis 异常被拒绝: ${(err as Error).message}`);
      return;
    }
    if (result === null) {
      this.logger.debug('定时发布调度锁被占用 跳过本次执行');
    }
  }

  /**
   * 每5分钟清理异常发布记录（2026-08-23 P2 保守化重写）
   *
   * 策略（防双消费）：
   * - 仅对 publishing 状态超过 2 小时未终态的记录置 failed
   *   （附原因"执行超时被清理"）——正常发布远短于该窗口，超时即视为执行器丢失
   * - queued / scheduled 记录一律不动：此前对 queued 的自动重新入队存在
   *   与 BullMQ 消费者双消费的竞态，保守起见交由既有队列语义自行处理
   *
   * P1：本任务会改状态，必须互斥——使用严格分布式锁防多实例并发恢复。
   */
  @Cron('*/5 * * * *')
  async cleanupStaleRecords(): Promise<void> {
    const lockKey = 'publish-scheduler:cleanup:lock';
    let result: void | null;
    try {
      result = await this.distributedLock.withLockStrict(lockKey, () => this.failStalePublishingRecords());
    } catch (err) {
      this.logger.error(`异常记录清理因 Redis 异常被拒绝: ${(err as Error).message}`);
      return;
    }
    if (result === null) {
      this.logger.debug('异常记录清理锁被占用 跳过本次执行');
    }
  }

  /**
   * 扫描到期的定时发布任务并加入队列（受分布式锁保护）
   */
  private async scanScheduledPublishes(): Promise<void> {
    try {
      const now = new Date();
      const scheduledRecords = await this.recordRepo.find({
        where: {
          status: 'scheduled',
          scheduledAt: LessThanOrEqual(now),
        },
        take: 50,
      });

      if (scheduledRecords.length === 0) return;

      this.logger.log(`发现 ${scheduledRecords.length} 条到期定时发布任务`);

      for (const record of scheduledRecords) {
        try {
          record.status = 'queued';
          await this.recordRepo.save(record);

          await this.publishQueue.add('publish', {
            recordId: record.id,
            contentId: record.contentId,
            platform: record.platform,
            accountId: record.accountId,
            userId: record.createdBy,
          }, {
            attempts: 3,
            backoff: { type: 'exponential', delay: 5000 },
          });

          this.logger.log(`定时发布任务已入队: recordId=${record.id}`);
        } catch (error) {
          this.logger.error(`定时发布任务入队失败: recordId=${record.id}, ${(error as Error).message}`);
          record.status = 'failed';
          record.errorMessage = `定时发布入队失败: ${(error as Error).message}`;
          await this.recordRepo.save(record).catch(() => { });
        }
      }
    } catch (error) {
      this.logger.error(`定时发布扫描失败: ${(error as Error).message}`, (error as Error).stack);
    }
  }

  /**
   * 清理逻辑本体（受 cleanupStaleRecords 的严格分布式锁保护）：
   * 仅将 publishing 超过 2 小时的记录置 failed，queued/scheduled 一律不动
   */
  private async failStalePublishingRecords(): Promise<void> {
    try {
      const cutoff = new Date(Date.now() - PUBLISHING_TIMEOUT_HOURS * 60 * 60 * 1000);
      const staleRecords = await this.recordRepo.find({
        where: { status: 'publishing', updatedAt: LessThanOrEqual(cutoff) },
        take: 50,
      });

      if (staleRecords.length === 0) return;

      this.logger.warn(`发现 ${staleRecords.length} 条超时 publishing 记录，标记为 failed`);

      for (const record of staleRecords) {
        try {
          record.status = 'failed';
          record.errorMessage = '执行超时被清理';
          await this.recordRepo.save(record);
          this.logger.warn(`记录 ${record.id} publishing 超时(${PUBLISHING_TIMEOUT_HOURS}h)，已置为 failed`);
        } catch (error) {
          this.logger.error(`清理记录 ${record.id} 失败: ${(error as Error).message}`);
        }
      }
    } catch (error) {
      this.logger.error(`清理超时发布记录失败: ${(error as Error).message}`, (error as Error).stack);
    }
  }
}