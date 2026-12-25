import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThan } from 'typeorm';
import { PlatformAccountEntity } from '../../matrix/entities/platform-account.entity';
import { NotificationService } from '../../notification/notification.service';
import { DistributedLockService } from '../../../common/lock/distributed-lock.service';

@Injectable()
export class HealthCheckScheduler {
  private readonly logger = new Logger(HealthCheckScheduler.name);

  constructor(
    @InjectRepository(PlatformAccountEntity)
    private readonly accountRepo: Repository<PlatformAccountEntity>,
    private readonly notificationService: NotificationService,
    private readonly distributedLock: DistributedLockService,
  ) {}

  /**
   * P1：健康检查会改写账号状态并发送通知，切换到 withLockStrict（fail-closed），
   * 防止多实例在 Redis 故障期间重复扣减健康分、重复发送过期通知。
   */
  @Cron(CronExpression.EVERY_5_MINUTES)
  async checkAccountHealth(): Promise<void> {
    this.logger.log('执行账号健康检查');
    try {
      const result = await this.distributedLock.withLockStrict(
        'cron:health-check',
        () => this.runOnce(),
      );
      if (result === null) {
        this.logger.debug('健康检查锁被占用 跳过本次执行');
      }
    } catch (err) {
      this.logger.error(`健康检查因 Redis 异常被拒绝(fail-closed): ${(err as Error).message}`);
    }
  }

  /** 健康检查逻辑本体（受 cron:health-check 锁保护） */
  private async runOnce(): Promise<void> {
    try {
      const accounts = await this.accountRepo.find({
        where: { accountStatus: 'active' },
      });

      for (const account of accounts) {
        const isTokenExpired = account.tokenExpiresAt
          ? new Date() > account.tokenExpiresAt
          : false;

        if (isTokenExpired) {
          account.accountStatus = 'expired';
          account.healthScore = Math.max(0, account.healthScore - 10);
          await this.accountRepo.save(account);

          await this.notificationService.create(
            account.createdBy,
            'account_expired',
            '账号令牌过期',
            `账号 ${account.displayName || account.platformUsername} 的令牌已过期`,
          );
        }
      }
    } catch (error) {
      this.logger.error(`健康检查异常: ${(error as Error).message}`, (error as Error).stack);
    }
  }
}
