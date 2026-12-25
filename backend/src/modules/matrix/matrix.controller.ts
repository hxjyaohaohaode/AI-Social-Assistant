import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
  Res,
  Logger,
  BadRequestException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MatrixService } from './matrix.service';
import { MatrixBatchService } from './services/matrix-batch.service';
import { streamCsvResponse, formatCsvDate } from '../../common/utils/csv-stream.util';
import { DouyinOAuthService } from './services/douyin-oauth.service';
import { SecurityService } from './services/security.service';
import { AccountSyncService } from './services/account-sync.service';
import { AccountHealthService } from './services/account-health.service';
import { AccountAssignmentService, ContentProfile, TargetAudience } from './services/account-assignment.service';
import { PlatformAccountEntity } from './entities/platform-account.entity';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { Response } from 'express';

@ApiTags('矩阵管理')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('menu:matrix')
@Controller('matrix')
export class MatrixController {
  private readonly logger = new Logger(MatrixController.name);

  constructor(
    private readonly matrixService: MatrixService,
    private readonly matrixBatchService: MatrixBatchService,
    private readonly douyinOAuthService: DouyinOAuthService,
    private readonly securityService: SecurityService,
    private readonly accountSyncService: AccountSyncService,
    private readonly accountHealthService: AccountHealthService,
    private readonly accountAssignmentService: AccountAssignmentService,
    @InjectRepository(PlatformAccountEntity)
    private readonly accountRepo: Repository<PlatformAccountEntity>,
  ) { }

  @Post('accounts')
  @ApiOperation({ summary: '创建平台账号' })
  async createAccount(
    @Body() data: Record<string, unknown>,
    @CurrentUser() user: { id: string },
  ) {
    return this.matrixService.createAccount(data as Partial<import('./entities/platform-account.entity').PlatformAccountEntity>, user.id);
  }

  @Get('accounts')
  @ApiOperation({ summary: '获取账号列表（非 super_admin 仅本人账号）' })
  async findAllAccounts(
    @Query('page') page = 1,
    @Query('pageSize') pageSize = 20,
    @Query('platform') platform?: string,
    @Query('status') status?: string,
    @Query('groupId') groupId?: string,
    @Query('keyword') keyword?: string,
    @CurrentUser() user?: { id: string; roleCodes?: string[] },
  ) {
    // 参数对齐：前端 AccountListParams 支持 status/groupId/keyword 过滤
    const result = await this.matrixService.findAllAccounts(Number(page), Number(pageSize), platform, {
      status,
      groupId,
      keyword,
    }, user);
    // P1 安全修复：脱敏后返回，移除加密的 accessToken/refreshToken/cookieData
    return {
      items: result.items.map((a) => this.matrixService.sanitizeAccount(a)),
      total: result.total,
    };
  }

  @Get('accounts/status')
  @ApiOperation({ summary: '获取异常账号数量' })
  async getAccountStatus(@CurrentUser() user: { id: string }) {
    const abnormalCount = await this.matrixService.getAbnormalAccountCount(user.id);
    return { abnormalCount };
  }

  // Task 18.2: 健康概览端点（静态路径，必须在 :id 之前）
  @Get('accounts/health-summary')
  @ApiOperation({ summary: '获取所有账号健康概览（Task 18.2）' })
  async getHealthSummary() {
    return this.accountHealthService.getHealthSummary();
  }

  // Task 18.3: AI 推荐账号端点（静态路径，必须在 :id 之前）
  // ============ Task 2.2：批量操作（H-04；静态段路由置于 accounts/:id 之前防遮蔽） ============

  @Get('accounts/export')
  @ApiOperation({ summary: '导出账号元数据 CSV（owner 口径；不含任何凭证字段）' })
  async exportAccounts(
    @Query('ids') ids: string | undefined,
    @CurrentUser() user: { id: string; permissions?: readonly string[] },
    @Res() res: Response,
  ) {
    const idList = (ids || '').split(',').map((s) => s.trim()).filter(Boolean);
    const items = await this.matrixBatchService.listForExport(idList, user);
    streamCsvResponse(res, `matrix-accounts-${Date.now()}.csv`, ['账号ID', '平台', '绑定类型', '显示名', '平台用户名', '账号状态', '健康分', '粉丝数', '所属分组', '最近同步', '创建时间'], items.map((a) => [a.id, a.platform, a.bindingType, a.displayName || ', a.platformUsername || ', a.accountStatus, a.healthScore, a.followerCount || ', a.groupId || ', formatCsvDate(a.lastSyncAt), formatCsvDate(a.createdAt)]));
  }

  @Post('accounts/batch-status')
  @ApiOperation({ summary: '批量设置账号状态（active/disabled）' })
  async batchSetAccountStatus(
    @Body() body: { ids?: string[]; status?: string },
    @CurrentUser() user: { id: string; permissions?: readonly string[] },
  ) {
    if (!Array.isArray(body.ids) || body.ids.length === 0) {
      throw new BadRequestException('ids 不能为空');
    }
    if (!body.status) {
      throw new BadRequestException('status 不能为空');
    }
    return this.matrixBatchService.batchSetStatus(body.ids, body.status, user);
  }

  @Post('accounts/batch-refresh-token')
  @ApiOperation({ summary: '批量刷新 OAuth token（复用单账号刷新链路，逐条汇总）' })
  async batchRefreshToken(
    @Body() body: { ids?: string[] },
    @CurrentUser() user: { id: string; permissions?: readonly string[] },
  ) {
    if (!Array.isArray(body.ids) || body.ids.length === 0) {
      throw new BadRequestException('ids 不能为空');
    }
    return this.matrixBatchService.batchRefreshToken(body.ids, user);
  }
  @Post('accounts/recommend')
  @ApiOperation({ summary: 'AI 智能账号推荐（Task 18.3）' })
  async recommendAccounts(
    @Body() body: { contentProfile: ContentProfile; targetAudience?: TargetAudience },
  ) {
    return this.accountAssignmentService.recommendAccounts(
      body.contentProfile,
      body.targetAudience,
    );
  }

  @Get('accounts/:id')
  @ApiOperation({ summary: '获取账号详情（仅本人账号）' })
  async findAccountById(
    @Param('id') id: string,
    @CurrentUser() user: { id: string; roleCodes?: string[] },
  ) {
    // P1 安全修复：脱敏后返回，移除加密的 accessToken/refreshToken/cookieData
    const account = await this.matrixService.findAccountById(id, user);
    return this.matrixService.sanitizeAccount(account);
  }

  // Task 18.2: 单账号健康检测端点
  @Get('accounts/:id/health')
  @ApiOperation({ summary: '检测账号健康状态（Task 18.2）' })
  async checkAccountHealth(@Param('id') id: string) {
    return this.accountHealthService.checkAccountHealth(id);
  }

  // Task 18.1: 绑定 Cookie
  @Post('accounts/:id/bind-cookie')
  @ApiOperation({ summary: '绑定账号 Cookie（Task 18.1，仅本人账号）' })
  async bindCookie(
    @Param('id') id: string,
    @Body() body: { cookieData: string },
    @CurrentUser() user: { id: string; roleCodes?: string[] },
  ) {
    await this.matrixService.bindCookie(id, body.cookieData, user);
    return { message: 'Cookie 绑定成功', accountId: id };
  }

  // Task 18.1: 绑定 OAuth
  @Post('accounts/:id/bind-oauth')
  @ApiOperation({ summary: '通过 OAuth code 绑定账号（Task 18.1，仅本人账号）' })
  async bindOAuth(
    @Param('id') id: string,
    @Body() body: { code: string },
    @CurrentUser() user: { id: string; roleCodes?: string[] },
  ) {
    return this.matrixService.bindOAuth(id, body.code, user);
  }

  // Task 18.1: 解绑账号凭证
  @Post('accounts/:id/unbind')
  @ApiOperation({ summary: '解绑账号凭证（Task 18.1，仅本人账号）' })
  async unbindAccount(
    @Param('id') id: string,
    @CurrentUser() user: { id: string; roleCodes?: string[] },
  ) {
    await this.matrixService.unbindAccount(id, user);
    return { message: '账号凭证已解绑', accountId: id };
  }

  @Put('accounts/:id')
  @ApiOperation({ summary: '更新账号信息（仅本人账号，白名单字段）' })
  async updateAccount(
    @Param('id') id: string,
    @Body() data: Record<string, unknown>,
    @CurrentUser() user: { id: string; roleCodes?: string[] },
  ) {
    return this.matrixService.updateAccount(id, data as Partial<import('./entities/platform-account.entity').PlatformAccountEntity>, user);
  }

  @Delete('accounts/:id')
  @ApiOperation({ summary: '删除账号（仅本人账号）' })
  async removeAccount(
    @Param('id') id: string,
    @CurrentUser() user: { id: string; roleCodes?: string[] },
  ) {
    return this.matrixService.removeAccount(id, user);
  }

  // 修复1：已删除死代码端点 @Get('accounts/:id/health') —— 仅查本地字段，与 @Post('accounts/:id/health-check') 重复且无真实检测。
  // 真实健康检查统一走 POST /accounts/:id/health-check → matrixService.performHealthCheck（调用平台 API）。

  @Get('oauth/douyin')
  @ApiOperation({ summary: '抖音OAuth授权（直接获取URL）' })
  async douyinOAuth(@CurrentUser() user: { id: string }) {
    const validation = await this.douyinOAuthService.validateConfig();
    if (!validation.valid) {
      return { authUrl: '', message: validation.message };
    }
    const authUrl = await this.douyinOAuthService.generateAuthUrl(user.id);
    return { authUrl };
  }

  @Public()
  @Get('oauth/douyin/callback')
  @ApiOperation({ summary: '抖音OAuth回调' })
  async douyinOAuthCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Res() res: Response,
  ) {
    // 安全校验：验证 state 签名和时效，防止 CSRF 攻击
    if (!state) {
      this.logger.error('抖音OAuth回调缺少state参数');
      res.send(this.buildOAuthResponseHtml('error', 'douyin', 'invalid_state'));
      return;
    }

    const stateVerification = this.douyinOAuthService.verifySecureState(state);
    if (!stateVerification.valid) {
      this.logger.error(`抖音OAuth回调state验证失败: ${stateVerification.reason}`);
      res.send(this.buildOAuthResponseHtml('error', 'douyin', 'invalid_state'));
      return;
    }

    try {
      const tokenData = await this.douyinOAuthService.handleCallback(code);
      const userId = stateVerification.userId!;

      let account = await this.accountRepo.findOne({
        where: { platform: 'douyin', platformUserId: tokenData.openId },
      });

      if (account) {
        account.accessToken = this.securityService.encrypt(tokenData.accessToken);
        account.refreshToken = this.securityService.encrypt(tokenData.refreshToken);
        account.tokenExpiresAt = new Date(Date.now() + tokenData.expiresIn * 1000);
        account.accountStatus = 'active';
        account.lastSyncAt = new Date();
        await this.accountRepo.save(account);
      } else {
        account = this.accountRepo.create({
          platform: 'douyin',
          platformUserId: tokenData.openId,
          accessToken: this.securityService.encrypt(tokenData.accessToken),
          refreshToken: this.securityService.encrypt(tokenData.refreshToken),
          tokenExpiresAt: new Date(Date.now() + tokenData.expiresIn * 1000),
          accountStatus: 'active',
          healthScore: 100,
          createdBy: userId,
          lastSyncAt: new Date(),
        });
        await this.accountRepo.save(account);
      }

      try {
        await this.accountSyncService.syncAccount(account.id);
      } catch (syncError) {
        this.logger.warn(`OAuth回调后自动同步用户数据失败: ${(syncError as Error).message}`);
      }

      res.send(this.buildOAuthResponseHtml('success', 'douyin', '', account.id));
    } catch (error) {
      this.logger.error(`抖音OAuth回调失败: ${(error as Error).message}`);
      res.send(this.buildOAuthResponseHtml('error', 'douyin', error instanceof Error ? error.message : 'auth_failed'));
    }
  }

  private buildOAuthResponseHtml(
    status: 'success' | 'error',
    platform: string,
    reason: string,
    accountId?: string,
  ): string {
    const safeReason = reason.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
    const data = JSON.stringify({
      type: status === 'success' ? 'OAUTH_SUCCESS' : 'OAUTH_ERROR',
      status,
      platform,
      accountId: accountId || '',
      reason: status === 'error' ? reason : '',
    });
    return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>OAuth授权结果</title></head>
<body style="text-align:center;font-family:sans-serif;padding-top:60px;">
  <h2>${status === 'success' ? '[成功] 授权成功' : '[失败] 授权失败'}</h2>
  <p>${status === 'success' ? '账号绑定完成，窗口即将关闭...' : '授权过程中出现错误，请关闭此窗口重试'}</p>
  ${reason ? `<p style="color:#999;font-size:12px;">${safeReason}</p>` : ''}
  <script>
    if (window.opener) {
      window.opener.postMessage(${data}, window.location.origin);
      setTimeout(function() { window.close(); }, 1000);
    }
  </script>
</body>
</html>`;
  }

  @Post('groups')
  @ApiOperation({ summary: '创建账号分组' })
  async createGroup(
    @Body() data: Record<string, unknown>,
    @CurrentUser() user: { id: string },
  ) {
    return this.matrixService.createGroup(data as Partial<import('./entities/account-group.entity').AccountGroupEntity>, user.id);
  }

  @Get('groups')
  @ApiOperation({ summary: '获取分组列表' })
  async findAllGroups(
    @Query('page') page = 1,
    @Query('pageSize') pageSize = 50,
  ) {
    return this.matrixService.findAllGroups(Number(page), Number(pageSize));
  }

  @Get('groups/:id')
  @ApiOperation({ summary: '获取账号组详情' })
  async getGroupById(@Param('id') id: string) {
    return this.matrixService.findGroupById(id);
  }

  @Put('groups/:id')
  @ApiOperation({ summary: '更新账号组' })
  async updateGroup(
    @Param('id') id: string,
    @Body() body: { name?: string; description?: string },
  ) {
    return this.matrixService.updateGroup(id, body);
  }

  @Delete('groups/:id')
  @ApiOperation({ summary: '删除分组' })
  async removeGroup(@Param('id') id: string) {
    return this.matrixService.removeGroup(id);
  }

  // 修复2：新增批量分配账号到分组 API
  @Post('groups/:id/accounts')
  @ApiOperation({ summary: '批量分配账号到指定分组' })
  async assignAccountsToGroup(
    @Param('id') id: string,
    @Body() body: { accountIds: string[] },
  ) {
    return this.matrixService.assignAccountsToGroup(id, body.accountIds || []);
  }

  @Post('accounts/:id/health-check')
  @ApiOperation({ summary: '执行账号健康检查' })
  async performHealthCheck(@Param('id') id: string) {
    return this.matrixService.performHealthCheck(id);
  }

  @Post('accounts/oauth/authorize')
  @ApiOperation({ summary: '发起OAuth授权' })
  async authorizeOAuth(
    @CurrentUser() user: { id: string },
    @Body() data: { platform: string },
  ) {
    return this.matrixService.authorizeOAuth(data.platform, user.id);
  }

  @Post('accounts/:id/oauth/refresh')
  @ApiOperation({ summary: '刷新OAuth令牌' })
  async refreshOAuthToken(@Param('id') id: string) {
    return this.matrixService.refreshOAuthToken(id);
  }

  @Get('operation-logs')
  @ApiOperation({ summary: '获取操作日志' })
  async getOperationLogs(
    @Query('page') page = 1,
    @Query('pageSize') pageSize = 20,
    @Query('accountId') accountId?: string,
  ) {
    return this.matrixService.getOperationLogs(Number(page), Number(pageSize), accountId);
  }

  @Post('accounts/:id/sync')
  @ApiOperation({ summary: '同步账号数据' })
  async syncAccount(
    @Param('id') id: string,
    @CurrentUser() user: { id: string },
  ) {
    // 修复1：改走 matrixService.syncAccount 以写入操作日志（含 operatorId）
    return this.matrixService.syncAccount(id, user.id);
  }

  @Post('accounts/sync-all')
  @ApiOperation({ summary: '同步所有账号数据' })
  async syncAllAccounts() {
    return this.accountSyncService.syncAllAccounts();
  }

  @Get('accounts/:id/cookie-status')
  @ApiOperation({ summary: '检测Cookie有效性' })
  async checkCookieStatus(@Param('id') id: string) {
    return this.accountSyncService.checkCookieValid(id);
  }

  @Put('accounts/:id/cookie')
  @ApiOperation({ summary: '更新账号Cookie数据（仅本人账号，统一走加密+归属校验链路）' })
  async updateAccountCookie(
    @Param('id') id: string,
    @Body() body: { cookieData: string },
    @CurrentUser() user: { id: string; roleCodes?: string[] },
  ) {
    // 2026-08-23 IDOR 修复：原先直接操作 accountRepo 无归属校验，改走 bindCookie 统一链路
    await this.matrixService.bindCookie(id, body.cookieData, user);
    return { message: 'Cookie更新成功', accountId: id };
  }
}
