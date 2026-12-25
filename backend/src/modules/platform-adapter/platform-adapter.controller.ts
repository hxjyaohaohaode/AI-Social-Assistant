import {
    Controller,
    Get,
    Post,
    Delete,
    Body,
    Param,
    Query,
    Res,
    Logger,
    BadRequestException,
    UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { Response } from 'express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { PlatformAdapterFactory } from './services/platform-adapter.factory';
import { PlatformAccountService } from './services/platform-account.service';
import { UnifiedPublishService, UnifiedPublishRequest } from './services/unified-publish.service';
import { OauthStateUtil } from './utils/oauth-state.util';

/**
 * 平台适配器 Controller
 *
 * 路由设计：所有接口挂在 /api/platform-adapter 下
 *  - OAuth 授权流程（获取 URL + 回调）
 *  - 账号管理（列表/删除/刷新 token/健康度）
 *  - 统一发布（发布/状态查询/数据回流）
 */
@ApiTags('平台适配器')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('menu:matrix')
@Controller('platform-adapter')
export class PlatformAdapterController {
    private readonly logger = new Logger(PlatformAdapterController.name);

    constructor(
        private readonly adapterFactory: PlatformAdapterFactory,
        private readonly accountService: PlatformAccountService,
        private readonly publishService: UnifiedPublishService,
        private readonly oauthStateUtil: OauthStateUtil,
    ) { }

    // ============ OAuth 授权流程 ============

    @Get('oauth/:platform/url')
    @ApiOperation({ summary: '获取平台 OAuth 授权 URL' })
    @ApiQuery({ name: 'platform', enum: ['douyin', 'xiaohongshu'] })
    async getOAuthUrl(
        @Param('platform') platform: 'douyin' | 'xiaohongshu',
        @CurrentUser() user: { id: string },
    ): Promise<{ authUrl: string; platform: string }> {
        if (!this.adapterFactory.has(platform)) {
            throw new BadRequestException(`平台 ${platform} 暂未支持 OAuth`);
        }
        const adapter = this.adapterFactory.get(platform);
        const authUrl = await adapter.generateAuthUrl(user.id);
        return { authUrl, platform };
    }

    @Public()
    @Get('oauth/:platform/callback')
    @ApiOperation({ summary: 'OAuth 授权回调（浏览器跳转，无需 JWT）' })
    async oauthCallback(
        @Param('platform') platform: 'douyin' | 'xiaohongshu',
        @Query('code') code: string,
        @Query('state') state: string,
        @Res() res: Response,
    ): Promise<void> {
        if (!code || !state) {
            res.send(this.buildHtml('error', platform, '缺少 code 或 state 参数'));
            return;
        }
        if (!this.adapterFactory.has(platform)) {
            res.send(this.buildHtml('error', platform, `平台 ${platform} 暂未支持`));
            return;
        }

        try {
            const adapter = this.adapterFactory.get(platform);

            // P0-08: state 校验统一使用 OauthStateUtil.verifyState
            // 适用于所有 OAuth 平台(小红书/抖音):HMAC 签名 + 时间窗口(10 分钟) + nonce 一次性
            // 视频号 OAuth 未实现(P1-10 范围),不会进入此分支
            const verified = await this.oauthStateUtil.verifyState(state);
            if (!verified) {
                this.logger.warn(`oauth state invalid: platform=${platform}`);
                res.send(this.buildHtml('error', platform, 'oauth state invalid'));
                return;
            }
            const userId = verified.userId;

            const tokenData = await adapter.handleCallback(code, state);
            const account = await this.accountService.upsertFromOAuth(
                platform,
                userId,
                tokenData,
            );

            this.logger.log(`OAuth 授权成功: platform=${platform}, accountId=${account.id}`);
            res.send(this.buildHtml('success', platform, '', account.id));
        } catch (err) {
            this.logger.error(`OAuth 回调失败: platform=${platform}, err=${(err as Error).message}`);
            res.send(this.buildHtml('error', platform, (err as Error).message));
        }
    }

    private buildHtml(status: 'success' | 'error', platform: string, reason: string, accountId?: string): string {
        const safeReason = reason
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#x27;');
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
  <h2>${status === 'success' ? '✅ 授权成功' : '❌ 授权失败'}</h2>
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

    // ============ 账号管理 ============

    @Get('accounts')
    @ApiOperation({ summary: '查询平台账号列表（含 token 状态）' })
    async listAccounts(
        @Query('platform') platform?: string,
        @Query('status') status?: string,
        @Query('keyword') keyword?: string,
    ) {
        return this.accountService.listAccounts({ platform, status, keyword });
    }

    @Delete('accounts/:id')
    @ApiOperation({ summary: '删除平台账号（软删除）' })
    async deleteAccount(
        @Param('id') id: string,
        @CurrentUser() user: { id: string },
    ): Promise<{ success: boolean; accountId: string }> {
        await this.accountService.softDeleteAccount(id, user.id);
        return { success: true, accountId: id };
    }

    @Post('accounts/:id/refresh')
    @ApiOperation({ summary: '刷新平台账号 Token' })
    async refreshToken(
        @Param('id') id: string,
        @CurrentUser() user: { id: string },
    ): Promise<{ success: boolean; message: string }> {
        return this.accountService.refreshToken(id, user.id);
    }

    @Get('accounts/:id/health')
    @ApiOperation({ summary: '账号健康度检测' })
    async checkHealth(@Param('id') id: string) {
        return this.accountService.checkHealth(id);
    }

    // ============ 统一发布 ============

    @Post('publish')
    @ApiOperation({ summary: '统一发布内容到多平台' })
    async publish(
        @Body() req: UnifiedPublishRequest,
        @CurrentUser() user: { id: string },
    ) {
        return this.publishService.publish(req, user.id);
    }

    @Get('publish/:taskId/status')
    @ApiOperation({ summary: '查询发布任务状态' })
    async getPublishStatus(@Param('taskId') taskId: string) {
        return this.publishService.getPublishStatus(taskId);
    }

    @Get('publish/:taskId/analytics')
    @ApiOperation({ summary: '查询发布数据回流（按内容 ID 聚合）' })
    @ApiQuery({ name: 'platform', required: false })
    async getPublishAnalytics(
        @Param('taskId') taskId: string,
        @Query('platform') platform?: string,
    ) {
        // taskId 实际为 contentId（前端调用约束），保留参数名以匹配路由
        return this.publishService.getPublishAnalytics(taskId, platform);
    }
}
