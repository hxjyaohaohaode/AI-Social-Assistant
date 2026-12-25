import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThan, In } from 'typeorm';
import { PlatformAccountEntity } from '../entities/platform-account.entity';
import { Cron } from '@nestjs/schedule';
import { AccountSyncService } from './account-sync.service';
import { NotificationService } from '../../notification/notification.service';

@Injectable()
export class AccountCoordinationService {
  private readonly logger = new Logger(AccountCoordinationService.name);

  constructor(
    @ InjectRepository(PlatformAccountEntity)
    private readonly accountRepo: Repository<PlatformAccountEntity>,
    // 修复4：Cookie 定时失效检测需调用 accountSyncService.checkCookieValid 探测真实平台 API
    private readonly accountSyncService: AccountSyncService,
    // 修复4：Cookie 失效时通过 NotificationService 推送告警给账号所属用户
    private readonly notificationService: NotificationService,
  ) {}

  /**
   * 每天检查账号健康度并自动调级
   */
  @Cron('0 2 * * *')
  async dailyHealthCheck(): Promise<void> {
    try {
      const accounts = await this.accountRepo.find();
      let warned = 0;
      let frozen = 0;

      for (const account of accounts) {
        if (account.accountStatus === 'banned' || account.accountStatus === 'disabled') {
          continue;
        }

        // 健康分计算
        const healthScore = this.calculateHealthScore(account);

        if (healthScore < 40) {
          account.accountStatus = 'warning';
          account.healthScore = healthScore;
          frozen++;
          this.logger.warn(`账号健康分过低: ${account.platformUserId} (${account.platform}), score=${healthScore}`);
        } else if (healthScore < 60) {
          account.accountStatus = 'warning';
          account.healthScore = healthScore;
          warned++;
        } else {
          account.accountStatus = 'active';
          account.healthScore = healthScore;
        }

        await this.accountRepo.save(account);
      }

      this.logger.log(`账号健康检查完成: 总数=${accounts.length}, 警告=${warned}, 冻结=${frozen}`);
    } catch (error) {
      this.logger.error(`账号健康检查失败: ${(error as Error).message}`);
    }
  }

  /**
   * 检测失效账号并建议退役
   */
  @Cron('0 3 * * *')
  async detectStaleAccounts(): Promise<void> {
    try {
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

      const staleAccounts = await this.accountRepo.find({
        where: {
          accountStatus: 'active',
          lastSyncAt: LessThan(thirtyDaysAgo),
        },
      });

      for (const account of staleAccounts) {
        account.accountStatus = 'warning';
        account.healthScore = Math.max((account.healthScore || 100) - 20, 30);
        await this.accountRepo.save(account);
        this.logger.warn(`账号长期未同步,建议检查: ${account.platformUserId} (${account.platform})`);
      }

      if (staleAccounts.length > 0) {
        this.logger.log(`发现 ${staleAccounts.length} 个长期未同步账号`);
      }
    } catch (error) {
      this.logger.error(`失效账号检测失败: ${(error as Error).message}`);
    }
  }

  /**
   * 修复4：每 6 小时检测所有小红书/视频号账号的 Cookie 有效性。
   *
   * 设计意图：原 dailyHealthCheck 与 detectStaleAccounts 两个 Cron 都不检测 Cookie，
   * 导致 Cookie 过期后无法及时发现，用户发布时才报错。
   * 本任务复用 accountSyncService.checkCookieValid（已实现小红书/视频号的真实 API 探测），
   * 失效时通过 NotificationService 推送通知给账号所属用户。
   */
  @Cron('0 */6 * * *')
  async detectCookieExpiry(): Promise<void> {
    try {
      const accounts = await this.accountRepo.find({
        where: {
          platform: In(['xiaohongshu', 'wechat_channel']),
        },
      });

      const cookieAccounts = accounts.filter((a) => !!a.cookieData);
      if (cookieAccounts.length === 0) {
        return;
      }

      let invalidCount = 0;
      for (const account of cookieAccounts) {
        try {
          const result = await this.accountSyncService.checkCookieValid(account.id);
          if (!result.valid) {
            invalidCount++;
            // 标记账号为过期状态
            account.accountStatus = 'expired';
            account.healthScore = Math.min(account.healthScore, 30);
            await this.accountRepo.save(account);

            const nickname = account.displayName || account.platformUsername || account.platformUserId || account.id;
            this.logger.warn(`Cookie 失效: ${nickname} (${account.platform}) - ${result.message}`);

            // 推送通知给账号所属用户（createdBy 可能为空，跳过系统账号）
            if (account.createdBy) {
              try {
                await this.notificationService.create(
                  account.createdBy,
                  'cookie_expired',
                  `Cookie 失效提醒：${nickname}`,
                  `您的${account.platform === 'xiaohongshu' ? '小红书' : '微信视频号'}账号「${nickname}」Cookie 已失效（${result.message}），请尽快重新绑定以免影响发布。`,
                  { accountId: account.id, platform: account.platform },
                );
              } catch (notifyErr) {
                this.logger.warn(`推送 Cookie 失效通知失败: ${(notifyErr as Error).message}`);
              }
            }
          }
        } catch (err) {
          this.logger.warn(`检测账号 ${account.id} Cookie 失败: ${(err as Error).message}`);
        }
      }

      this.logger.log(`Cookie 失效检测完成: 检测 ${cookieAccounts.length} 个账号, 失效 ${invalidCount} 个`);
    } catch (error) {
      this.logger.error(`Cookie 定时失效检测失败: ${(error as Error).message}`);
    }
  }

  private calculateHealthScore(account: PlatformAccountEntity): number {
    let score = 80; // 基础分

    // Token有效性
    if (account.accessToken) {
      score += 10;
    } else if (account.cookieData) {
      score += 5;
    } else {
      score -= 20;
    }

    // 账号状态
    if (account.accountStatus === 'warning') {
      score -= 15;
    }

    // 最近同步时间（7天内+5分，14天内0分，超过14天-10分）
    if (account.lastSyncAt) {
      const daysSinceSync = (Date.now() - new Date(account.lastSyncAt).getTime()) / (1000 * 60 * 60 * 24);
      if (daysSinceSync < 7) score += 5;
      else if (daysSinceSync > 14) score -= 10;
    } else {
      score -= 15;
    }

    // 粉丝数趋势（简化）
    if (account.followerCount > 0) {
      score += Math.min(account.followerCount / 1000, 10);
    }

    return Math.max(0, Math.min(100, Math.round(score)));
  }
}
