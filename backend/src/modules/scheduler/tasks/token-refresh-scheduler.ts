import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThan } from 'typeorm';
import { PlatformAccountEntity } from '../../matrix/entities/platform-account.entity';
import { SecurityService } from '../../matrix/services/security.service';
import { DouyinOAuthService } from '../../matrix/services/douyin-oauth.service';
import { DistributedLockService } from '../../../common/lock/distributed-lock.service';

/**
 * 令牌刷新调度器。
 *
 * P1 锁收敛说明：
 * - 本类与 scheduler.service.handleTokenRefresh 存在同一刷新逻辑的两处入口，
 *   统一共享分布式锁键 `cron:token-refresh`，避免两个入口并发踩踏（重复刷新会
 *   使 refresh token 单次使用语义失效）。
 * - 使用 withLockStrict：Redis 异常时拒绝执行（fail-closed），防止多实例在
 *   Redis 故障期间各自无锁刷新同一批账号。
 * - @Cron 入口 refreshExpiringTokens 负责加锁；runOnce() 为无锁业务本体，
 *   供本类 cron 与 SchedulerService 委托调用复用。
 */
@Injectable()
export class TokenRefreshScheduler {
  private static readonly LOCK_KEY = 'cron:token-refresh';

  private readonly logger = new Logger(TokenRefreshScheduler.name);

  constructor(
    @InjectRepository(PlatformAccountEntity)
    private readonly accountRepo: Repository<PlatformAccountEntity>,
    private readonly securityService: SecurityService,
    private readonly douyinOAuthService: DouyinOAuthService,
    private readonly distributedLock: DistributedLockService,
  ) {}

  @Cron(CronExpression.EVERY_10_MINUTES)
  async refreshExpiringTokens(): Promise<void> {
    try {
      const result = await this.distributedLock.withLockStrict(
        TokenRefreshScheduler.LOCK_KEY,
        () => this.runOnce(),
      );
      if (result === null) {
        this.logger.debug('令牌刷新锁被占用 跳过本次执行');
      }
    } catch (err) {
      this.logger.error(`令牌刷新因 Redis 异常被拒绝(fail-closed): ${(err as Error).message}`);
    }
  }

  /**
   * 刷新逻辑本体（无锁版本）。调用方必须自行持有 `cron:token-refresh` 锁，
   * 或通过 @Cron 入口 refreshExpiringTokens 间接调用。
   */
  async runOnce(): Promise<void> {
    this.logger.log('检查即将过期的令牌');
    try {
      const accounts = await this.accountRepo.find({
        where: {
          accountStatus: 'active',
          tokenExpiresAt: LessThan(new Date(Date.now() + 3600000)),
        },
      });

      for (const account of accounts) {
        try {
          if (account.platform === 'douyin' && account.refreshToken) {
            const decryptedToken = this.securityService.decrypt(account.refreshToken);
            const tokens = await this.douyinOAuthService.refreshToken(decryptedToken);
            account.accessToken = this.securityService.encrypt(tokens.accessToken);
            account.refreshToken = this.securityService.encrypt(tokens.refreshToken);
            account.tokenExpiresAt = new Date(Date.now() + tokens.expiresIn * 1000);
            await this.accountRepo.save(account);
            this.logger.log(`账号 ${account.id} 令牌刷新成功`);
          }
        } catch (error) {
          this.logger.error(`账号 ${account.id} 令牌刷新失败: ${(error as Error).message}`);
          account.accountStatus = 'expired';
          await this.accountRepo.save(account);
        }
      }
    } catch (error) {
      this.logger.error(`令牌刷新检查异常: ${(error as Error).message}`, (error as Error).stack);
    }
  }
}
