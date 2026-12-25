import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThan, MoreThan, Not, IsNull } from 'typeorm';
import { PublishRecordEntity } from '../../cookie-bridge/entities/publish-record.entity';
import { TaskDispatcherService } from '../../cookie-bridge/services/task-dispatcher.service';
import { DistributedLockService } from '../../../common/lock/distributed-lock.service';

/**
 * Cookie 子系统数据校准调度器。
 *
 * 设计意图：
 *   - 每小时扫描一次发布记录，对发布后 24h 内的记录触发数据校准
 *   - 校准逻辑：对比 OAuth 拉取的数据 vs Cookie 拉取的数据
 *   - 差异 >20% 触发告警（由 FallbackStrategyService 判定）
 *   - 24h 后转为低频校准（每日一次，由 @Cron('0 3 * * *') 的低频任务处理）
 *
 * 调度策略：
 *   - 高频校准：每小时执行，处理 publishedAt 在 24h 内的记录
 *   - 低频校准：每日 3:00 执行，处理 publishedAt 超过 24h 的记录
 *   - 使用分布式锁防止多实例并发执行
 *
 * 信息时效: 截至 2026-07-27
 */
@Injectable()
export class CookieCalibrationScheduler {
  private readonly logger = new Logger(CookieCalibrationScheduler.name);

  /** 高频校准窗口：发布后 24h 内 */
  private static readonly HIGH_FREQ_WINDOW_HOURS = 24;
  /** 每轮最大校准记录数（防止一次性压垮 Python 子系统） */
  private static readonly BATCH_SIZE = 20;

  constructor(
    @InjectRepository(PublishRecordEntity)
    private readonly publishRecordRepo: Repository<PublishRecordEntity>,
    private readonly taskDispatcher: TaskDispatcherService,
    private readonly distributedLock: DistributedLockService,
  ) {}

  /**
   * 高频校准：每小时执行一次，处理发布后 24h 内的成功记录。
   * P1：切换到 withLockStrict —— Redis 异常时拒绝执行（fail-closed），
   * 防止多实例在 Redis 故障期间重复触发校准任务压垮 Python 子系统。
   */
  @Cron('0 * * * *')
  async runHighFrequencyCalibration(): Promise<void> {
    const lockKey = 'cookie-calibration:high-freq:lock';
    let result: void | null;
    try {
      result = await this.distributedLock.withLockStrict(lockKey, async () => {
        await this.scanAndCalibrate(true);
      });
    } catch (err) {
      this.logger.error(`高频校准因 Redis 异常被拒绝: ${(err as Error).message}`);
      return;
    }
    if (result === null) {
      this.logger.debug('高频校准锁被占用，跳过本次执行');
    }
  }

  /**
   * 低频校准：每日 3:00 执行，处理发布超过 24h 的成功记录。
   */
  @Cron('0 3 * * *')
  async runLowFrequencyCalibration(): Promise<void> {
    const lockKey = 'cookie-calibration:low-freq:lock';
    let result: void | null;
    try {
      result = await this.distributedLock.withLockStrict(lockKey, async () => {
        await this.scanAndCalibrate(false);
      });
    } catch (err) {
      this.logger.error(`低频校准因 Redis 异常被拒绝: ${(err as Error).message}`);
      return;
    }
    if (result === null) {
      this.logger.debug('低频校准锁被占用，跳过本次执行');
    }
  }

  /**
   * 扫描并校准发布记录。
   *
   * @param highFrequency true=高频(24h内), false=低频(24h前)
   */
  private async scanAndCalibrate(highFrequency: boolean): Promise<void> {
    try {
      const now = new Date();
      const cutoff = new Date(now.getTime() - CookieCalibrationScheduler.HIGH_FREQ_WINDOW_HOURS * 60 * 60 * 1000);

      // 查询需要校准的发布记录：status=success 且有 platformContentId
      const queryBuilder = this.publishRecordRepo
        .createQueryBuilder('record')
        .where('record.status = :status', { status: 'success' })
        .andWhere('record.platform_content_id IS NOT NULL')
        .andWhere('record.published_at IS NOT NULL');

      if (highFrequency) {
        // 高频：publishedAt 在 24h 内
        queryBuilder.andWhere('record.published_at > :cutoff', { cutoff });
      } else {
        // 低频：publishedAt 在 24h 前
        queryBuilder.andWhere('record.published_at <= :cutoff', { cutoff });
      }

      // 2026-08-23 P2 轮转修复：改为 published_at 升序——此前 DESC 每轮都取
      // "最新20条"重复校准，旧记录永远排不上队；升序自然轮转覆盖全部待校准记录
      queryBuilder.orderBy('record.published_at', 'ASC').take(CookieCalibrationScheduler.BATCH_SIZE);

      const records = await queryBuilder.getMany();

      if (records.length === 0) {
        this.logger.debug(`无待校准记录 (${highFrequency ? '高频' : '低频'})`);
        return;
      }

      this.logger.log(
        `开始${highFrequency ? '高频' : '低频'}校准：${records.length} 条记录`,
      );

      let successCount = 0;
      let failCount = 0;

      // 串行触发校准（避免并发压垮 Python 子系统 + Chromium）
      for (const record of records) {
        try {
          const result = await this.taskDispatcher.dispatchCalibrateTask({
            publishRecordId: record.id,
            platform: record.platform,
            account: record.accountName,
            force: false,
          });

          if (result.success) {
            successCount++;
          } else {
            failCount++;
            this.logger.warn(
              `校准失败: recordId=${record.id} error=${result.error}`,
            );
          }
        } catch (err) {
          failCount++;
          this.logger.error(
            `校准异常: recordId=${record.id} error=${(err as Error).message}`,
          );
        }
      }

      this.logger.log(
        `${highFrequency ? '高频' : '低频'}校准完成: 成功=${successCount} 失败=${failCount}`,
      );
    } catch (err) {
      this.logger.error(
        `校准扫描异常: ${(err as Error).message}`,
        (err as Error).stack,
      );
    }
  }
}
