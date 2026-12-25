import { Injectable, BadRequestException } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { createHmac } from 'crypto';
import { BasePlatformAdapter } from './base-platform.adapter';
import {
    OAuthCallbackResult,
    PlatformCapabilities,
    PlatformContentAnalytics,
    PlatformAccountAnalytics,
    PublishAccountContext,
    PublishContentInput,
    PublishResult,
} from '../interfaces/platform-adapter.interface';
import { SettingsService } from '../../settings/settings.service';
import { OauthStateUtil } from '../utils/oauth-state.util';

/**
 * 小红书开放平台适配器
 *
 * 信息来源（截至 2026-07-18）：
 *  - 授权页：https://ark.xiaohongshu.com/ark/authorization
 *  - 网关统一入口：POST https://ark.xiaohongshu.com/ark/open_api/v3/common_controller
 *  - 签名算法：HMAC-SHA256（appId + method + timestamp + 业务参数 JSON）
 *  - accessToken 有效期 7 天，refreshToken 有效期 14 天
 *
 * 注意：
 *  1. 小红书开放平台目前主要面向企业商家，需企业资质 + 平台审核签约
 *  2. 笔记发布 API（method=note.create）需专门申请内容管理权限
 *  3. 笔记数据回流接口（method=note.data.get）需专门申请数据权限
 *  4. 本适配器实现完整的 OAuth + 签名 + 笔记发布流程，具体接口签名需以官方文档为准
 */

const XHS_LIMITS = {
    TITLE_MAX_LENGTH: 20,
    BODY_MAX_LENGTH: 1000,
    TAG_MAX_COUNT: 10,
    IMAGE_MAX_COUNT: 18,
} as const;

/** 小红书网关公共参数 */
interface XhsGatewayParams {
    appId: string;
    version: string;
    sign: string;
    timestamp: string;
    method: string;
}

@Injectable()
export class XiaohongshuAdapter extends BasePlatformAdapter {
    readonly platform = 'xiaohongshu' as const;

    private readonly gatewayUrl = 'https://ark.xiaohongshu.com/ark/open_api/v3/common_controller';
    private readonly authUrl = 'https://ark.xiaohongshu.com/ark/authorization';

    constructor(
        private readonly httpService: HttpService,
        private readonly settingsService: SettingsService,
        private readonly oauthStateUtil: OauthStateUtil,
    ) {
        super('XiaohongshuAdapter');
    }

    // ============ 凭证加载（优先从 settings 读取，回退到环境变量） ============

    private async loadCredentials(): Promise<{ appId: string; appSecret: string; redirectUri: string }> {
        const settings = await this.settingsService.getAll();
        const appId = settings['XHS_APP_ID'] || process.env.XHS_APP_ID || '';
        const appSecret = settings['XHS_APP_SECRET'] || process.env.XHS_APP_SECRET || '';
        const redirectUri =
            settings['XHS_REDIRECT_URI'] ||
            process.env.XHS_REDIRECT_URI ||
            'http://localhost:3002/api/platform-adapter/oauth/xiaohongshu/callback';

        if (!appId || !appSecret) {
            this.logger.warn(
                '小红书 OAuth 凭证未配置！请在系统设置>平台集成中填写 XHS_APP_ID 和 XHS_APP_SECRET。' +
                '获取方式：联系小红书开放平台商务，签约后获取应用凭证。',
            );
        }
        return { appId, appSecret, redirectUri };
    }

    // ============ HMAC-SHA256 签名 ============

    /**
     * 小红书签名算法：HMAC-SHA256
     * 签名串拼接顺序：appId + method + timestamp + 业务参数 JSON 字符串
     * 用 appSecret 作为 HMAC key，输出 hex 小写
     */
    private sign(
        appId: string,
        method: string,
        timestamp: string,
        bizParams: Record<string, unknown>,
        appSecret: string,
    ): string {
        const bizJson = JSON.stringify(bizParams);
        const signStr = `${appId}${method}${timestamp}${bizJson}`;
        return createHmac('sha256', appSecret).update(signStr).digest('hex');
    }

    private buildGatewayParams(
        appId: string,
        appSecret: string,
        method: string,
        bizParams: Record<string, unknown>,
    ): XhsGatewayParams {
        const timestamp = Date.now().toString();
        const sign = this.sign(appId, method, timestamp, bizParams, appSecret);
        return { appId, version: '2.0', sign, timestamp, method };
    }

    // ============ OAuth 授权流程 ============

    async generateAuthUrl(userId: string): Promise<string> {
        const { appId, redirectUri } = await this.loadCredentials();
        if (!appId) {
            throw new BadRequestException('小红书 OAuth 未配置：请在系统设置>平台集成中填写 XHS_APP_ID');
        }
        // P0-08: state 携带 HMAC-SHA256 签名 + 时间戳 + 一次性 nonce（防 CSRF / 防重放）
        // 格式：base64url(payload).base64url(hmac)，校验在 controller 层 verifyState 完成
        const state = await this.oauthStateUtil.generateState(userId);
        const params = new URLSearchParams({
            appId,
            redirectUri,
            state,
        });
        this.logger.log(`生成小红书 OAuth 授权 URL: userId=${userId}`);
        return `${this.authUrl}?${params.toString()}`;
    }

    async handleCallback(code: string, state: string): Promise<OAuthCallbackResult> {
        if (!code) throw new BadRequestException('小红书 OAuth 回调缺少 code 参数');
        if (!state) throw new BadRequestException('小红书 OAuth 回调缺少 state 参数');

        const { appId, appSecret } = await this.loadCredentials();
        if (!appId || !appSecret) {
            throw new BadRequestException('小红书 OAuth 未配置：请在系统设置>平台集成中填写应用凭证');
        }

        const bizParams = { code };
        const gateway = this.buildGatewayParams(appId, appSecret, 'oauth.getAccessToken', bizParams);

        const res = await firstValueFrom(
            this.httpService.post(
                this.gatewayUrl,
                { ...gateway, ...bizParams },
                {
                    headers: { 'Content-Type': 'application/json' },
                    timeout: 15000,
                    validateStatus: () => true,
                },
            ),
        );

        const body = res.data;
        if (!body?.success || body?.error_code !== 0) {
            const msg = body?.msg || body?.error_msg || '换取 access_token 失败';
            this.logger.error(`小红书 OAuth 换取 token 失败: ${msg}, raw=${JSON.stringify(body)}`);
            throw new BadRequestException(`小红书 OAuth 授权失败: ${msg}`);
        }

        const data = body.data || {};
        return {
            platform: 'xiaohongshu',
            accessToken: data.accessToken,
            refreshToken: data.refreshToken,
            expiresIn: this.computeExpiresInSeconds(data.accessTokenExpiresAt),
            openId: data.sellerId || data.openId || '',
            userInfo: {
                nickname: data.sellerName,
            },
        };
    }

    async refreshAccessToken(refreshToken: string): Promise<{
        accessToken: string;
        refreshToken: string;
        expiresIn: number;
    }> {
        if (!refreshToken) throw new BadRequestException('小红书刷新 token 缺少 refreshToken');

        const { appId, appSecret } = await this.loadCredentials();
        if (!appId || !appSecret) {
            throw new BadRequestException('小红书 OAuth 未配置：请在系统设置>平台集成中填写应用凭证');
        }

        const bizParams = { refreshToken };
        const gateway = this.buildGatewayParams(appId, appSecret, 'oauth.refreshToken', bizParams);

        const res = await firstValueFrom(
            this.httpService.post(
                this.gatewayUrl,
                { ...gateway, ...bizParams },
                {
                    headers: { 'Content-Type': 'application/json' },
                    timeout: 15000,
                    validateStatus: () => true,
                },
            ),
        );

        const body = res.data;
        if (!body?.success || body?.error_code !== 0) {
            throw new BadRequestException(`小红书刷新 token 失败: ${body?.msg || '未知错误'}`);
        }

        const data = body.data || {};
        return {
            accessToken: data.accessToken,
            refreshToken: data.refreshToken || refreshToken,
            expiresIn: this.computeExpiresInSeconds(data.accessTokenExpiresAt),
        };
    }

    /** 根据过期时间戳计算剩余秒数（兜底 7 天） */
    private computeExpiresInSeconds(expiresAtMs?: number): number {
        if (!expiresAtMs) return 7 * 24 * 3600;
        const diff = Math.floor((expiresAtMs - Date.now()) / 1000);
        return diff > 0 ? diff : 7 * 24 * 3600;
    }

    // ============ 笔记发布流程 ============

    /**
     * 小红书笔记创建：method=note.create
     * 必填：title / content / 至少一张 image 或 video
     * 图片优先上传到小红书文件服务器获取 fileId，再随笔记一起提交
     *
     * 注意：本接口需申请"内容管理权限"，且企业资质审核通过后才能调用
     */
    async publish(content: PublishContentInput, account: PublishAccountContext): Promise<PublishResult> {
        if (!account.accessToken) {
            throw new BadRequestException('小红书发布失败：账号缺少 accessToken');
        }
        const validation = await this.validateContent(content);
        if (!validation.valid) {
            throw new BadRequestException(`小红书内容校验失败: ${validation.errors.join('; ')}`);
        }

        const { appId, appSecret } = await this.loadCredentials();
        if (!appId || !appSecret) {
            throw new BadRequestException('小红书 OAuth 未配置：请在系统设置>平台集成中填写应用凭证');
        }

        // 1. 上传媒体素材（图片/视频），返回 fileId 列表
        const mediaFileIds: string[] = [];
        const images = content.images || (content.coverUrl ? [content.coverUrl] : []);
        if (images.length > 0) {
            for (const url of images.slice(0, XHS_LIMITS.IMAGE_MAX_COUNT)) {
                const fileId = await this.uploadMedia(url, account.accessToken, appId, appSecret, 'image');
                if (fileId) mediaFileIds.push(fileId);
            }
        }
        if (content.videoUrl) {
            const fileId = await this.uploadMedia(
                content.videoUrl,
                account.accessToken,
                appId,
                appSecret,
                'video',
            );
            if (fileId) mediaFileIds.push(fileId);
        }

        // 2. 创建笔记
        const bizParams = {
            accessToken: account.accessToken,
            title: content.title.slice(0, XHS_LIMITS.TITLE_MAX_LENGTH),
            content: (content.body || '').slice(0, XHS_LIMITS.BODY_MAX_LENGTH),
            mediaFileIds,
            topics: (content.hashtags || []).slice(0, XHS_LIMITS.TAG_MAX_COUNT),
            visibility: 'public',
        };
        const gateway = this.buildGatewayParams(appId, appSecret, 'note.create', bizParams);

        const res = await firstValueFrom(
            this.httpService.post(
                this.gatewayUrl,
                { ...gateway, ...bizParams },
                {
                    headers: { 'Content-Type': 'application/json' },
                    timeout: 30000,
                    validateStatus: () => true,
                },
            ),
        );

        const body = res.data;
        if (!body?.success || body?.error_code !== 0) {
            throw new Error(`小红书笔记创建失败: ${body?.msg || body?.error_msg || '未知错误'}`);
        }

        const noteId = body.data?.noteId || body.data?.note_id || '';
        this.logger.log(`小红书笔记发布成功: noteId=${noteId}`);

        return {
            platform: 'xiaohongshu',
            postId: noteId || `xhs_${Date.now()}`,
            postUrl: noteId ? `https://www.xiaohongshu.com/discovery/item/${noteId}` : undefined,
            status: body.data?.status === 'audit' ? 'under_review' : 'published',
            message: body.data?.status === 'audit' ? '笔记已提交审核' : '笔记发布成功',
            raw: body,
        };
    }

    /** 上传媒体文件到小红书文件服务器，返回 fileId */
    private async uploadMedia(
        mediaUrl: string,
        accessToken: string,
        appId: string,
        appSecret: string,
        type: 'image' | 'video',
    ): Promise<string | null> {
        const bizParams = { accessToken, mediaUrl, type };
        const gateway = this.buildGatewayParams(appId, appSecret, 'media.upload', bizParams);

        try {
            const res = await firstValueFrom(
                this.httpService.post(
                    this.gatewayUrl,
                    { ...gateway, ...bizParams },
                    {
                        headers: { 'Content-Type': 'application/json' },
                        timeout: 60000,
                        validateStatus: () => true,
                    },
                ),
            );
            const body = res.data;
            if (body?.success && body?.error_code === 0) {
                return body.data?.fileId || body.data?.file_id || null;
            }
            this.logger.warn(`小红书媒体上传失败: ${body?.msg}, url=${mediaUrl}`);
            return null;
        } catch (err) {
            this.logger.warn(`小红书媒体上传异常: ${(err as Error).message}, url=${mediaUrl}`);
            return null;
        }
    }

    async validateContent(content: PublishContentInput): Promise<{ valid: boolean; errors: string[] }> {
        const errors: string[] = [];
        if (!content.title || content.title.trim().length === 0) {
            errors.push('小红书标题不能为空');
        } else if (content.title.length > XHS_LIMITS.TITLE_MAX_LENGTH) {
            errors.push(`小红书标题不能超过 ${XHS_LIMITS.TITLE_MAX_LENGTH} 字`);
        }
        if (content.body && content.body.length > XHS_LIMITS.BODY_MAX_LENGTH) {
            errors.push(`小红书正文不能超过 ${XHS_LIMITS.BODY_MAX_LENGTH} 字`);
        }
        if (!content.videoUrl && (!content.images || content.images.length === 0) && !content.coverUrl) {
            errors.push('小红书笔记必须包含至少一张图片或一个视频');
        }
        return { valid: errors.length === 0, errors };
    }

    async getPreview(
        content: PublishContentInput,
        _account: PublishAccountContext,
    ): Promise<Record<string, unknown>> {
        return {
            platform: 'xiaohongshu',
            titlePreview: (content.title || '').slice(0, XHS_LIMITS.TITLE_MAX_LENGTH),
            bodyPreview: (content.body || '').slice(0, 100),
            mediaCount: (content.images?.length || 0) + (content.videoUrl ? 1 : 0),
            tagsPreview: (content.hashtags || []).slice(0, XHS_LIMITS.TAG_MAX_COUNT),
        };
    }

    // ============ 数据回流 ============

    /** 查询笔记数据：曝光/阅读/点赞/收藏/评论 */
    async getContentAnalytics(
        postId: string,
        account: PublishAccountContext,
    ): Promise<PlatformContentAnalytics> {
        if (!account.accessToken) {
            throw new BadRequestException('小红书数据查询失败：账号缺少 accessToken');
        }
        const { appId, appSecret } = await this.loadCredentials();
        const bizParams = { accessToken: account.accessToken, noteId: postId };
        const gateway = this.buildGatewayParams(appId, appSecret, 'note.data.get', bizParams);

        const res = await firstValueFrom(
            this.httpService.post(
                this.gatewayUrl,
                { ...gateway, ...bizParams },
                {
                    headers: { 'Content-Type': 'application/json' },
                    timeout: 15000,
                    validateStatus: () => true,
                },
            ),
        );

        const body = res.data;
        if (!body?.success || body?.error_code !== 0) {
            throw new Error(`小红书笔记数据查询失败: ${body?.msg || '未知错误'}`);
        }

        const data = body.data || {};
        return {
            postId,
            exposureCount: this.toNumber(data.exposureCount ?? data.exposure_count),
            readCount: this.toNumber(data.readCount ?? data.read_count),
            likeCount: this.toNumber(data.likeCount ?? data.like_count),
            collectCount: this.toNumber(data.collectCount ?? data.collect_count),
            commentCount: this.toNumber(data.commentCount ?? data.comment_count),
            shareCount: this.toNumber(data.shareCount ?? data.share_count),
            fetchedAt: new Date().toISOString(),
        };
    }

    /** 查询账号数据：粉丝数 */
  async getAccountAnalytics(account: PublishAccountContext): Promise<PlatformAccountAnalytics> {
    const data = await this.getAccountData(account.id || '', account.accessToken);
    return {
      followerCount: this.toNumber(data.followerCount ?? data.follower_count),
      totalPostCount: this.toNumber(data.noteCount ?? data.note_count),
      fetchedAt: new Date().toISOString(),
    };
  }

  /** 旧版兼容方法：返回原始账号数据 */
  async getAccountData(_accountId: string, accessToken: string): Promise<Record<string, unknown>> {
    if (!accessToken) {
      throw new BadRequestException('小红书账号数据查询失败：账号缺少 accessToken');
    }
    const { appId, appSecret } = await this.loadCredentials();
    const bizParams = { accessToken };
    const gateway = this.buildGatewayParams(appId, appSecret, 'user.profile.get', bizParams);

    const res = await firstValueFrom(
      this.httpService.post(
        this.gatewayUrl,
        { ...gateway, ...bizParams },
        {
          headers: { 'Content-Type': 'application/json' },
          timeout: 15000,
          validateStatus: () => true,
        },
      ),
    );

    const body = res.data;
    if (!body?.success || body?.error_code !== 0) {
      throw new Error(`小红书账号数据查询失败: ${body?.msg || '未知错误'}`);
    }
    return body.data || {};
  }

    private toNumber(v: unknown): number | undefined {
        if (v === undefined || v === null) return undefined;
        const n = Number(v);
        return Number.isFinite(n) ? n : undefined;
    }

    getCapabilities(): PlatformCapabilities {
        return {
            canPublish: true,
            canPublishViaApi: true,
            canCollectData: true,
            canCollectCompetitorData: false,
            canManageComments: true,
            canAutoReply: false,
            maxTitleLength: XHS_LIMITS.TITLE_MAX_LENGTH,
            maxBodyLength: XHS_LIMITS.BODY_MAX_LENGTH,
            supportedFormats: ['jpg', 'png', 'mp4'],
            requiresOAuth: true,
            requiresEnterpriseVerification: true,
        };
    }
}
