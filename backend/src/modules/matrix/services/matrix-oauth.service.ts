import { Injectable, BadRequestException, Logger, NotImplementedException } from '@nestjs/common';
import { SecurityService } from './security.service';
import { DouyinOAuthService } from './douyin-oauth.service';
import { AccountSyncService } from './account-sync.service';
import { MatrixAccountService } from './matrix-account.service';
import { MatrixOperationLogService } from './matrix-operation-log.service';

/**
 * 矩阵 OAuth 授权与同步子服务
 *
 * 职责：
 *   - 发起 OAuth 授权（authorizeOAuth）：根据平台返回授权 URL 或 Cookie 引导
 *   - 刷新 OAuth 令牌（refreshOAuthToken）：调用抖音 refresh_token 接口
 *   - 同步账号数据（syncAccount）：委托给 AccountSyncService 并写入操作日志
 *
 * 设计意图：从 MatrixService 中拆分"OAuth 与同步"相关逻辑，主 Service 仅负责协调。
 *           这三个方法均为"调用外部平台 API"型操作，归于一类便于维护。
 *
 * P1-10.6：视频号 OAuth 显式禁用 — 对 wechat_channel 平台的 authorizeOAuth 抛
 *   NotImplementedException，spec 允许"实化或显式禁用"二选一。鉴于微信视频号 OAuth
 *   接口对第三方应用未开放，本任务选择显式禁用路径。
 */
@Injectable()
export class MatrixOAuthService {
  private readonly logger = new Logger(MatrixOAuthService.name);

  constructor(
    private readonly accountService: MatrixAccountService,
    private readonly securityService: SecurityService,
    private readonly douyinOAuthService: DouyinOAuthService,
    private readonly accountSyncService: AccountSyncService,
    private readonly operationLogService: MatrixOperationLogService,
  ) {}

  async authorizeOAuth(
    platform: string,
    userId: string,
  ): Promise<Record<string, unknown>> {
    try {
      if (platform === 'douyin') {
        const validation = await this.douyinOAuthService.validateConfig();
        if (!validation.valid) {
          return { platform, authUrl: '', message: validation.message, bindMode: 'oauth' };
        }
        // P1 修复：直接传 userId 给 generateAuthUrl，由其内部 generateSecureState(userId) 生成带签名的安全 state。
        // 原代码将 state 字符串当 userId 传入，导致回调中 verifySecureState 解析出的 userId 被污染（含时间戳后缀），
        // 进而使账号的 createdBy 字段记录了错误的值。
        const authUrl = await this.douyinOAuthService.generateAuthUrl(userId);
        return { platform, authUrl, bindMode: 'oauth' };
      }
      if (platform === 'xiaohongshu') {
        return {
          platform,
          authUrl: '',
          message: '小红书暂未开放OAuth API接口，请使用Cookie方式绑定。在浏览器中登录小红书创作者中心(chuangzuo.xiaohongshu.com)，按F12打开开发者工具→Application→Cookies，复制所有Cookie数据。每个小红书账号需分别绑定。',
          bindMode: 'cookie',
        };
      }
      if (platform === 'wechat_channel') {
        // P1-10.6：视频号 OAuth 显式禁用 — 抛 NotImplementedException
        // 设计意图：spec 要求"实化或显式禁用"二选一。视频号 OAuth 接口对第三方应用未开放，
        //   无法实化真实调用，因此选择显式禁用路径。客户端应改用 Cookie 方式绑定视频号账号。
        this.logger.warn('视频号 OAuth 功能未实现，已显式禁用（抛出 NotImplementedException）');
        throw new NotImplementedException(
            '视频号 OAuth 接口未对第三方应用开放（P1-10.6 显式禁用），请使用 Cookie 方式绑定',
        );
      }
      return { platform, authUrl: '', message: `${platform} OAuth 暂未支持`, bindMode: 'cookie' };
    } catch (error) {
      this.logger.error(`发起OAuth授权失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async refreshOAuthToken(id: string): Promise<Record<string, unknown>> {
    try {
      const account = await this.accountService.findAccountById(id);
      if (!account.refreshToken) {
        throw new BadRequestException('账号没有可用的refreshToken');
      }

      if (account.platform === 'douyin') {
        const decryptedRefreshToken = this.securityService.decrypt(account.refreshToken);
        const tokenData = await this.douyinOAuthService.refreshToken(decryptedRefreshToken);

        account.accessToken = this.securityService.encrypt(tokenData.accessToken);
        account.refreshToken = this.securityService.encrypt(tokenData.refreshToken);
        account.tokenExpiresAt = new Date(Date.now() + tokenData.expiresIn * 1000);
        account.lastSyncAt = new Date();
        await this.accountService.persistAccount(account);

        // 修复1：记录 OAuth 令牌刷新日志
        await this.operationLogService.writeOperationLog(account, 'oauth_refresh', 'success', '令牌刷新成功');

        return { accountId: account.id, platform: account.platform, message: '令牌刷新成功' };
      }

      await this.operationLogService.writeOperationLog(account, 'oauth_refresh', 'failed', `${account.platform} 令牌刷新暂未支持`);
      return { accountId: account.id, platform: account.platform, message: `${account.platform} 令牌刷新暂未支持` };
    } catch (error) {
      // 修复1：刷新失败也记录日志
      if (!(error instanceof BadRequestException)) {
        try {
          const account = await this.accountService.findAccountById(id);
          await this.operationLogService.writeOperationLog(account, 'oauth_refresh', 'failed', `令牌刷新失败: ${(error as Error).message}`);
        } catch { /* ignore */ }
      }
      if (error instanceof BadRequestException) throw error;
      this.logger.error(`刷新OAuth令牌失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 修复1：syncAccount 包装方法，委托给 AccountSyncService 并写入操作日志。
   * Controller 的 POST /accounts/:id/sync 改为调用此方法（而非直接调 accountSyncService）。
   */
  async syncAccount(accountId: string, operatorId?: string): Promise<Record<string, unknown>> {
    const account = await this.accountService.findAccountById(accountId);
    try {
      const result = await this.accountSyncService.syncAccount(accountId);
      await this.operationLogService.writeOperationLog(account, 'sync', 'success', '账号数据同步成功', operatorId);
      return result;
    } catch (error) {
      await this.operationLogService.writeOperationLog(account, 'sync', 'failed', `同步失败: ${(error as Error).message}`, operatorId);
      throw error;
    }
  }
}
