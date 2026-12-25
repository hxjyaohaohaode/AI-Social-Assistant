import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PlatformAccountEntity } from '../entities/platform-account.entity';
import { AccountSyncService } from './account-sync.service';
import { NotificationService } from '../../notification/notification.service';
import type {
  AccountAlert,
  AccountHealthResult,
  AccountHealthSummaryItem,
} from './account-health.types';

/**
 * 账号健康监控服务（Task 18.2）。
 *
 * 设计意图：
 *   1. 与现有 AccountCoordinationService 的每日健康检查/每 6 小时 Cookie 检测错开，
 *      本服务聚焦"按需单账号检测"与"每小时轻量概览扫描"，不重复实现平台 API 探测，
 *      而是复用 AccountSyncService.checkCookieValid 与 MatrixService 的抖音 Token 检测。
 *   2. checkAccountHealth(accountId) 返回结构化健康结果（状态/分数/告警列表/检测时间）。
 *   3. 定时任务仅做"概览扫描"——读取本地 healthScore/accountStatus/lastSyncAt，
 *      对阈值异常账号发送通知，不调用平台 API（避免高频请求触发风控）。
 *   4. 真正的 API 探测仍由 MatrixService.performHealthCheck（用户主动触发）
 *      与 AccountCoordinationService 的低频 Cron 负责。
 *
 * 信息时效：截至 2026-07-15
 */
@Injectable()
export class AccountHealthService {
  private readonly logger = new Logger(AccountHealthService.name);

  /** 健康分阈值：低于此值标记为 warning，低于 critical 标记为 expired */
  private static readonly WARNING_THRESHOLD = 60;
  private static readonly CRITICAL_THRESHOLD = 30;
  /** 超过此天数未同步视为告警 */
  private static readonly STALE_DAYS = 7;

  constructor(
    @InjectRepository(PlatformAccountEntity)
    private readonly accountRepo: Repository<PlatformAccountEntity>,
    private readonly accountSyncService: AccountSyncService,
    private readonly notificationService: NotificationService,
  ) {}

  /**
   * 检查单个账号的健康状态（Task 18.2）。
   * Cookie 账号调用 API 探测，OAuth 账号基于本地过期时间判断，
   * 综合计算 healthScore 并持久化，返回结构化结果（含告警列表）。
   */
  async checkAccountHealth(accountId: string): Promise<AccountHealthResult> {
    const account = await this.findAccount(accountId);
    const alerts = await this.collectAlerts(account);
    const cookieValid = await this.probeCookie(account);
    const tokenValid = this.probeToken(account);
    const healthScore = this.computeHealthScore(account, cookieValid, tokenValid);
    const status = this.deriveStatus(healthScore, alerts);
    if (account.healthScore !== healthScore || account.accountStatus !== status) {
      account.healthScore = healthScore;
      if (account.accountStatus !== 'banned' && account.accountStatus !== 'disabled') {
        account.accountStatus = status;
      }
      await this.accountRepo.save(account);
    }
    return {
      accountId: account.id,
      platform: account.platform,
      displayName: this.resolveDisplayName(account),
      bindingType: account.bindingType,
      status: account.accountStatus,
      healthScore,
      cookieValid,
      tokenValid,
      lastSyncAt: account.lastSyncAt ? account.lastSyncAt.toISOString() : null,
      alerts,
      checkedAt: new Date().toISOString(),
    };
  }

  /**
   * 获取所有账号的健康概览（轻量查询，不调用平台 API）。
   */
  async getHealthSummary(): Promise<AccountHealthSummaryItem[]> {
    const accounts = await this.accountRepo.find({
      order: { healthScore: 'ASC' },
    });
    return accounts.map((a) => ({
      accountId: a.id,
      platform: a.platform,
      displayName: this.resolveDisplayName(a),
      bindingType: a.bindingType,
      status: a.accountStatus,
      healthScore: a.healthScore,
      lastSyncAt: a.lastSyncAt ? a.lastSyncAt.toISOString() : null,
      hasAlerts: a.healthScore < AccountHealthService.WARNING_THRESHOLD,
    }));
  }

  /**
   * 定时任务（Task 18.2 要求每 1 小时）：扫描异常账号发送通知。
   *
   * 设计意图：仅扫描本地字段，不调用平台 API，避免高频请求触发风控。
   * 真实的 Cookie/Token 探测由 AccountCoordinationService 的低频 Cron 负责。
   */
  @Cron(CronExpression.EVERY_HOUR)
  async hourlyHealthScan(): Promise<void> {
    try {
      const accounts = await this.accountRepo.find();
      let alertCount = 0;
      for (const account of accounts) {
        if (account.accountStatus === 'banned' || account.accountStatus === 'disabled') {
          continue;
        }
        const alerts = this.scanLocalAlerts(account);
        if (alerts.length === 0) continue;
        alertCount++;
        await this.notifyCriticalAlerts(account, alerts);
      }
      if (alertCount > 0) {
        this.logger.log(`每小时健康扫描完成: ${alertCount}/${accounts.length} 个账号存在告警`);
      }
    } catch (error) {
      this.logger.error(`每小时健康扫描失败: ${(error as Error).message}`, (error as Error).stack);
    }
  }

  /**
   * 收集账号告警列表（用于按需检测时）。
   */
  private async collectAlerts(account: PlatformAccountEntity): Promise<AccountAlert[]> {
    const alerts: AccountAlert[] = [];
    const cookieValid = await this.probeCookie(account);
    if (cookieValid === false) {
      alerts.push({ level: 'critical', code: 'cookie_invalid', message: 'Cookie 失效' });
    }
    const tokenValid = this.probeToken(account);
    if (tokenValid === false) {
      alerts.push({ level: 'critical', code: 'token_expired', message: 'OAuth Token 已过期' });
    } else if (tokenValid === true && account.tokenExpiresAt) {
      const hoursLeft = Math.floor(
        (new Date(account.tokenExpiresAt).getTime() - Date.now()) / (1000 * 60 * 60),
      );
      if (hoursLeft < 24) {
        alerts.push({
          level: 'warning',
          code: 'token_expiring_soon',
          message: `OAuth Token 将在 ${hoursLeft} 小时后过期`,
        });
      }
    }
    if (account.lastSyncAt) {
      const days = (Date.now() - new Date(account.lastSyncAt).getTime()) / (1000 * 60 * 60 * 24);
      if (days > AccountHealthService.STALE_DAYS) {
        alerts.push({
          level: 'warning',
          code: 'stale_sync',
          message: `已 ${Math.floor(days)} 天未同步`,
        });
      }
    } else {
      alerts.push({ level: 'warning', code: 'never_synced', message: '账号从未同步' });
    }
    if (account.accountStatus === 'banned') {
      alerts.push({ level: 'critical', code: 'account_banned', message: '账号已被封禁' });
    } else if (account.accountStatus === 'disabled') {
      alerts.push({ level: 'critical', code: 'account_disabled', message: '账号已被禁用' });
    }
    return alerts;
  }

  /**
   * 探测 Cookie 有效性（仅对 cookie 账号调用 API）。
   * 返回 null 表示账号无 Cookie 或检测异常。
   */
  private async probeCookie(account: PlatformAccountEntity): Promise<boolean | null> {
    if (!account.cookieData) return null;
    try {
      const result = await this.accountSyncService.checkCookieValid(account.id);
      return result.valid;
    } catch (error) {
      this.logger.warn(`账号 ${account.id} Cookie 检测异常: ${(error as Error).message}`);
      return null;
    }
  }

  /**
   * 探测 OAuth Token 有效性（基于本地过期时间）。
   * 返回 null 表示账号无 Token 或缺少过期时间字段。
   */
  private probeToken(account: PlatformAccountEntity): boolean | null {
    if (!account.accessToken) return null;
    if (!account.tokenExpiresAt) return null;
    return new Date(account.tokenExpiresAt).getTime() > Date.now();
  }

  /**
   * 扫描本地字段告警（用于 hourly cron，不调用 API）。
   */
  private scanLocalAlerts(account: PlatformAccountEntity): AccountAlert[] {
    const alerts: AccountAlert[] = [];
    if (account.accessToken && account.tokenExpiresAt) {
      if (new Date(account.tokenExpiresAt).getTime() <= Date.now()) {
        alerts.push({ level: 'critical', code: 'token_expired', message: 'OAuth Token 已过期' });
      }
    }
    if (account.lastSyncAt) {
      const days = (Date.now() - new Date(account.lastSyncAt).getTime()) / (1000 * 60 * 60 * 24);
      if (days > AccountHealthService.STALE_DAYS) {
        alerts.push({
          level: 'warning',
          code: 'stale_sync',
          message: `已 ${Math.floor(days)} 天未同步`,
        });
      }
    }
    if (account.healthScore < AccountHealthService.CRITICAL_THRESHOLD) {
      alerts.push({
        level: 'critical',
        code: 'low_health_score',
        message: `健康分过低 (${account.healthScore})`,
      });
    }
    return alerts;
  }

  /**
   * 推送 critical 级别告警通知给账号所属用户。
   */
  private async notifyCriticalAlerts(
    account: PlatformAccountEntity,
    alerts: AccountAlert[],
  ): Promise<void> {
    const criticalAlerts = alerts.filter((a) => a.level === 'critical');
    if (criticalAlerts.length === 0 || !account.createdBy) return;
    try {
      const nickname = this.resolveDisplayName(account);
      await this.notificationService.create(
        account.createdBy,
        'account_health_alert',
        `账号健康告警：${nickname}`,
        criticalAlerts.map((a) => a.message).join('；'),
        { accountId: account.id, platform: account.platform, alerts: criticalAlerts },
      );
    } catch (err) {
      this.logger.warn(`推送账号健康告警失败: ${(err as Error).message}`);
    }
  }

  /**
   * 基于现有字段 + 探测结果计算健康分（0-100）。
   */
  private computeHealthScore(
    account: PlatformAccountEntity,
    cookieValid: boolean | null,
    tokenValid: boolean | null,
  ): number {
    let score = 50;
    if (tokenValid === true) score += 30;
    else if (tokenValid === false) score -= 20;
    if (cookieValid === true) score += 25;
    else if (cookieValid === false) score -= 20;
    if (account.lastSyncAt) {
      const days = (Date.now() - new Date(account.lastSyncAt).getTime()) / (1000 * 60 * 60 * 24);
      if (days < 1) score += 15;
      else if (days < 7) score += 8;
      else if (days > 14) score -= 15;
    } else {
      score -= 10;
    }
    if (account.accountStatus === 'banned' || account.accountStatus === 'disabled') {
      score = Math.min(score, 10);
    }
    return Math.max(0, Math.min(100, Math.round(score)));
  }

  private deriveStatus(
    score: number,
    alerts: AccountAlert[],
  ): PlatformAccountEntity['accountStatus'] {
    const hasCritical = alerts.some((a) => a.level === 'critical');
    if (hasCritical && score < AccountHealthService.CRITICAL_THRESHOLD) return 'expired';
    if (score < AccountHealthService.WARNING_THRESHOLD) return 'warning';
    return 'active';
  }

  private resolveDisplayName(account: PlatformAccountEntity): string {
    return account.displayName || account.platformUsername || account.platformUserId || account.id;
  }

  private async findAccount(id: string): Promise<PlatformAccountEntity> {
    const account = await this.accountRepo.findOne({ where: { id } });
    if (!account) throw new NotFoundException(`账号 ${id} 不存在`);
    return account;
  }
}
