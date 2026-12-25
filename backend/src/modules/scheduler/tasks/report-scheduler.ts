import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ReportGeneratorService } from '../../analytics/report-generator.service';
import { NotificationService } from '../../notification/notification.service';
import { DistributedLockService } from '../../../common/lock/distributed-lock.service';

@Injectable()
export class ReportScheduler {
  private readonly logger = new Logger(ReportScheduler.name);

  constructor(
    private readonly reportGenerator: ReportGeneratorService,
    private readonly notificationService: NotificationService,
    private readonly distributedLock: DistributedLockService,
  ) {}

  /**
   * P1：周报/月报生成切换到 withLockStrict（fail-closed）——
   * 多实例部署下防止同一份报告被重复生成与重复通知。
   */
  @Cron('0 9 * * 1')
  async generateWeeklyReport(): Promise<void> {
    this.logger.log('生成周报');
    try {
      const result = await this.distributedLock.withLockStrict(
        'cron:weekly-report',
        () => this.reportGenerator.generateWeeklyReport(),
      );
      if (result === null) {
        this.logger.debug('周报锁被占用 跳过本次执行');
        return;
      }
      this.logger.log('周报生成成功');
    } catch (error) {
      this.logger.error(`周报生成失败: ${(error as Error).message}`, (error as Error).stack);
    }
  }

  @Cron('0 9 1 * *')
  async generateMonthlyReport(): Promise<void> {
    this.logger.log('生成月报');
    try {
      const result = await this.distributedLock.withLockStrict(
        'cron:monthly-report',
        () => this.reportGenerator.generateMonthlyReport(),
      );
      if (result === null) {
        this.logger.debug('月报锁被占用 跳过本次执行');
        return;
      }
      this.logger.log('月报生成成功');
    } catch (error) {
      this.logger.error(`月报生成失败: ${(error as Error).message}`, (error as Error).stack);
    }
  }
}
