import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { PlatformAccountEntity } from '../entities/platform-account.entity';
import { OperationStatus } from '../entities/operation-log.entity';
import { SecurityService } from './security.service';
import { AccountSyncService } from './account-sync.service';
import { NotificationGateway } from '../../notification/notification.gateway';
import { MatrixAccountService } from './matrix-account.service';
import { MatrixOperationLogService } from './matrix-operation-log.service';

/**
 * 矩阵账号健康检查子服务
 *
 * 职责：
 *   - 真实健康检查（performHealthCheck）：调用各平台 API 验证凭证有效性
 *   - 抖音 Token 有效性检测（checkDouyinTokenValid）
 *
 * 健康分计算规则（综合 token 与 cookie 两类凭证）：
 *   - token 有效（OAuth 账号，调用抖音 user/info API 验证）：40 分
 *   - cookie 有效（Cookie 账号，调用 accountSyncService.checkCookieValid）：30 分
 *   - 最近 7 天内有同步/发布活动：20 分
 *   - 账号状态无异常（非 banned/disabled/expired）：10 分
 *
 * 设计意图：从 MatrixService 中拆分"健康检查"相关逻辑，主 Service 仅负责协调。
 *           OAuth 账号（抖音）无 cookie，cookie 账号（小红书/视频号）无 token，
 *           因此单一账号的最高分取决于其绑定方式，这是设计上的取舍——重点是真实 API 验证。
 */
@Injectable()
export class MatrixHealthService {
  private readonly logger = new Logger(MatrixHealthService.name);

  constructor(
    private readonly accountService: MatrixAccountService,
    private readonly securityService: SecurityService,
    private readonly accountSyncService: AccountSyncService,
    private readonly httpService: HttpService,
    private readonly notificationGateway: NotificationGateway,
    private readonly operationLogService: MatrixOperationLogService,
  ) {}

  /**
   * 修复3：执行真实健康检查，调用各平台 API 验证凭证有效性。
   */
  async performHealthCheck(id: string): Promise<Record<string, unknown>> {
    try {
      const account = await this.accountService.findAccountById(id);
      let tokenValid = false;
      let cookieValid = false;
      let tokenMessage = '';
      let cookieMessage = '';

      // 1. 调用真实平台 API 验证凭证
      if (account.platform === 'douyin' && account.accessToken) {
        const tokenCheck = await this.checkDouyinTokenValid(account);
        tokenValid = tokenCheck.valid;
        tokenMessage = tokenCheck.message;
      } else if (
        (account.platform === 'xiaohongshu' || account.platform === 'wechat_channel') &&
        account.cookieData
      ) {
        // 复用 accountSyncService.checkCookieValid，它已实现小红书/视频号的真实 API 探测
        const cookieCheck = await this.accountSyncService.checkCookieValid(account.id);
        cookieValid = cookieCheck.valid;
        cookieMessage = cookieCheck.message;
      }

      // 2. 综合计算健康分
      let healthScore = 0;
      if (tokenValid) healthScore += 40;
      if (cookieValid) healthScore += 30;
      const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
      if (account.lastSyncAt && Date.now() - account.lastSyncAt.getTime() < sevenDaysMs) {
        healthScore += 20;
      }
      if (account.accountStatus === 'active' || account.accountStatus === 'warning') {
        healthScore += 10;
      }

      // 3. 根据检测结果调整账号状态（直接通过 repo save，调用 accountService.updateAccount 会触发凭证重新加密）
      // 此处直接修改字段并保存，避免 updateAccount 内部的加密逻辑重复执行
      if (account.platform === 'douyin' && !tokenValid && account.accessToken) {
        account.accountStatus = 'expired';
      } else if (
        (account.platform === 'xiaohongshu' || account.platform === 'wechat_channel') &&
        !cookieValid &&
        account.cookieData
      ) {
        account.accountStatus = 'expired';
      } else if (account.accountStatus === 'expired' && (tokenValid || cookieValid)) {
        account.accountStatus = 'active';
      }

      account.healthScore = healthScore;
      account.lastSyncAt = new Date();
      // 复用 accountService 的 repo save：通过 updateAccount 不合适（会再次加密已加密的 token），
      // 此处直接通过账号实体的 persist 方法。为保持模块解耦，调用 accountService 暴露的 save 方法。
      await this.accountService.persistAccount(account);

      const detail = [
        tokenMessage ? `Token: ${tokenMessage}` : null,
        cookieMessage ? `Cookie: ${cookieMessage}` : null,
        `健康分: ${healthScore}`,
      ].filter(Boolean).join(' | ');
      const status: OperationStatus = (tokenValid || cookieValid) ? 'success' : 'failed';

      // 修复1：记录健康检查操作日志
      await this.operationLogService.writeOperationLog(account, 'health_check', status, detail);

      const payload = {
        accountId: account.id,
        platform: account.platform,
        status: account.accountStatus,
        healthScore,
        isTokenExpired: !tokenValid && !cookieValid,
        tokenValid,
        cookieValid,
        checkedAt: new Date().toISOString(),
      };

      // 修复5：通过 WebSocket 广播健康检查结果，监控页实时刷新
      try {
        this.notificationGateway.broadcast('account:health-update', payload);
      } catch (err) {
        this.logger.warn(`广播健康检查事件失败: ${(err as Error).message}`);
      }

      return payload;
    } catch (error) {
      this.logger.error(`执行健康检查失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 修复3：调用抖音 user/info API 验证 accessToken 是否真实有效。
   * 设计意图：原 performHealthCheck 仅比对本地 tokenExpiresAt 字段，无法发现 token 被平台侧吊销的情况。
   */
  private async checkDouyinTokenValid(
    account: PlatformAccountEntity,
  ): Promise<{ valid: boolean; message: string }> {
    try {
      const accessToken = this.securityService.decrypt(account.accessToken);
      const openId = account.platformUserId;
      const res = await firstValueFrom(
        this.httpService.get('https://open.douyin.com/user/info/', {
          params: { open_id: openId, access_token: accessToken },
          headers: { 'Content-Type': 'application/json' },
          timeout: 10000,
          validateStatus: () => true,
        }),
      );
      const body = res.data?.data;
      if (body && body.error_code === 0) {
        return { valid: true, message: 'Token有效' };
      }
      const errMsg = body?.description || body?.error || `HTTP ${res.status}`;
      return { valid: false, message: `Token无效: ${errMsg}` };
    } catch (error) {
      return { valid: false, message: `Token检测请求失败: ${(error as Error).message}` };
    }
  }
}
