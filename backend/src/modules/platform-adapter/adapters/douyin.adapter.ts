import { Injectable, BadRequestException } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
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
import { DouyinOAuthService } from '../../matrix/services/douyin-oauth.service';
import { OauthStateUtil } from '../utils/oauth-state.util';

/**
 * 抖音开放平台适配器
 *
 * 信息来源（截至 2026-07-18）：
 *  - OAuth：https://open.douyin.com/platform/oauth/connect/
 *  - Token：https://open.douyin.com/oauth/access_token/ 、 /oauth/refresh_token/
 *  - 视频上传（简单）：https://open.douyin.com/api/douyin/v1/video/upload_video/
 *  - 创建视频：https://open.douyin.com/api/douyin/v1/video/create_video/
 *  - 视频数据：https://open.douyin.com/api/douyin/v1/video/data/
 *  - 用户信息：https://open.douyin.com/user/info/
 *
 * P0-08: OAuth state 统一使用 OauthStateUtil（HMAC-SHA256 + 时间戳 + nonce 一次性），
 *        与小红书保持一致。matrix 模块的旧版 OAuth 流程保留独立实现（向后兼容）。
 */
@Injectable()
export class DouyinAdapter extends BasePlatformAdapter {
    readonly platform = 'douyin' as const;

    constructor(
        private readonly httpService: HttpService,
        private readonly douyinOAuthService: DouyinOAuthService,
        private readonly oauthStateUtil: OauthStateUtil,
    ) {
        super('DouyinAdapter');
    }

    // ============ OAuth 授权流程 ============

    async generateAuthUrl(userId: string): Promise<string> {
        // P0-08: state 由 OauthStateUtil 统一生成（base64url(payload).base64url(hmac) + nonce 一次性）
        const state = await this.oauthStateUtil.generateState(userId);
        // buildAuthUrl 仅拼接 URL,不生成 state(避免与 OauthStateUtil 重复)
        return this.douyinOAuthService.buildAuthUrl(state);
    }

    async handleCallback(code: string, _state: string): Promise<OAuthCallbackResult> {
        // P0-08: state 校验由 controller 层 OauthStateUtil.verifyState 完成,此处只负责 code 换 token
        // 保留 _state 参数以兼容 PlatformAdapter 接口签名
        const tokenData = await this.douyinOAuthService.handleCallback(code);
        return {
            platform: 'douyin',
            accessToken: tokenData.accessToken,
            refreshToken: tokenData.refreshToken,
            expiresIn: tokenData.expiresIn,
            openId: tokenData.openId,
        };
    }

    async refreshAccessToken(refreshToken: string): Promise<{
        accessToken: string;
        refreshToken: string;
        expiresIn: number;
    }> {
        return this.douyinOAuthService.refreshToken(refreshToken);
    }

    // ============ 视频发布流程 ============

    /**
     * 抖音视频发布：upload_video（上传文件得 video_id）→ create_video（创建视频）
     * 说明：当前实现走"简单上传"模式（视频 URL 拉取）。
     *       超过 128MB 视频需走分片上传（init_upload / part_upload / complete_upload），后续迭代。
     */
    async publish(content: PublishContentInput, account: PublishAccountContext): Promise<PublishResult> {
        if (!account.accessToken) {
            throw new BadRequestException('抖音发布失败：账号缺少 accessToken');
        }
        if (!account.openId) {
            throw new BadRequestException('抖音发布失败：账号缺少 openId');
        }
        if (!content.videoUrl) {
            throw new BadRequestException('抖音发布失败：必须提供 videoUrl');
        }

        // 1. 上传视频（PULL_FROM_URL 模式：抖音服务器主动拉取）
        const uploadRes = await firstValueFrom(
            this.httpService.post(
                'https://open.douyin.com/api/douyin/v1/video/upload_video/',
                {
                    video_url: content.videoUrl,
                },
                {
                    headers: {
                        'access-token': account.accessToken,
                        'Content-Type': 'application/json',
                    },
                    params: { open_id: account.openId },
                    timeout: 30000,
                    validateStatus: () => true,
                },
            ),
        );

        const uploadBody = uploadRes.data?.data;
        const uploadErr = uploadRes.data?.data?.error_code || uploadRes.data?.extra?.error_code;
        if (uploadErr && uploadErr !== 0) {
            const msg = uploadBody?.description || uploadRes.data?.extra?.description || '视频上传失败';
            throw new Error(`抖音视频上传失败: ${msg}`);
        }
        const videoId = uploadBody?.video?.video_id;
        if (!videoId) {
            throw new Error(`抖音视频上传返回数据不完整: ${JSON.stringify(uploadRes.data)}`);
        }

        // 2. 创建视频（标题/封面/标签）
        const text = this.buildPublishText(content);
        const createRes = await firstValueFrom(
            this.httpService.post(
                'https://open.douyin.com/api/douyin/v1/video/create_video/',
                {
                    video_id: videoId,
                    text,
                    cover_url: content.coverUrl || undefined,
                },
                {
                    headers: {
                        'access-token': account.accessToken,
                        'Content-Type': 'application/json',
                    },
                    params: { open_id: account.openId },
                    timeout: 30000,
                    validateStatus: () => true,
                },
            ),
        );

        const createBody = createRes.data?.data;
        const createErr = createRes.data?.data?.error_code || createRes.data?.extra?.error_code;
        if (createErr && createErr !== 0) {
            const msg = createBody?.description || createRes.data?.extra?.description || '创建视频失败';
            throw new Error(`抖音创建视频失败: ${msg}`);
        }

        const itemId = createBody?.item_id;
        this.logger.log(`抖音视频发布成功: itemId=${itemId}, videoId=${videoId}`);

        return {
            platform: 'douyin',
            postId: itemId || `dy_${Date.now()}`,
            postUrl: itemId ? `https://www.douyin.com/video/${itemId}` : undefined,
            status: itemId ? 'published' : 'under_review',
            message: itemId ? undefined : '视频已提交，等待平台审核',
            raw: createRes.data,
        };
    }

    /** 组装抖音发布文案：标题 + 正文 + 话题 */
    private buildPublishText(content: PublishContentInput): string {
        const parts: string[] = [];
        if (content.title) parts.push(content.title);
        if (content.body) parts.push(content.body);
        if (content.hashtags && content.hashtags.length > 0) {
            parts.push(content.hashtags.map((t) => (t.startsWith('#') ? t : `#${t}`)).join(' '));
        }
        return parts.join('\n').slice(0, 5000);
    }

    async validateContent(content: PublishContentInput): Promise<{ valid: boolean; errors: string[] }> {
        const errors: string[] = [];
        if (!content.title && !content.body) {
            errors.push('抖音内容必须包含标题或正文');
        }
        if (content.title && content.title.length > 55) {
            errors.push(`抖音标题不能超过 55 字（当前 ${content.title.length} 字）`);
        }
        if (!content.videoUrl) {
            errors.push('抖音发布必须提供视频 URL');
        }
        return { valid: errors.length === 0, errors };
    }

    async getPreview(
        content: PublishContentInput,
        _account: PublishAccountContext,
    ): Promise<Record<string, unknown>> {
        return {
            platform: 'douyin',
            title: content.title,
            body: content.body,
            hashtags: content.hashtags,
            videoUrl: content.videoUrl,
            coverUrl: content.coverUrl,
            textPreview: this.buildPublishText(content),
        };
    }

    // ============ 数据回流 ============

    /** 查询视频数据：播放/点赞/评论/分享 */
    async getContentAnalytics(
        postId: string,
        account: PublishAccountContext,
    ): Promise<PlatformContentAnalytics> {
        if (!account.accessToken || !account.openId) {
            throw new BadRequestException('抖音数据查询失败：账号缺少 accessToken 或 openId');
        }
        const res = await firstValueFrom(
            this.httpService.post(
                'https://open.douyin.com/api/douyin/v1/video/data/',
                { item_ids: [postId] },
                {
                    headers: {
                        'access-token': account.accessToken,
                        'Content-Type': 'application/json',
                    },
                    params: { open_id: account.openId },
                    timeout: 15000,
                    validateStatus: () => true,
                },
            ),
        );

        const errCode = res.data?.data?.error_code || res.data?.extra?.error_code;
        if (errCode && errCode !== 0) {
            throw new Error(`抖音视频数据查询失败: ${res.data?.data?.description || errCode}`);
        }
        const statList = res.data?.data?.list || [];
        const stat = statList[0] || {};

        return {
            postId,
            viewCount: this.toNumber(stat.play_count),
            likeCount: this.toNumber(stat.digg_count),
            commentCount: this.toNumber(stat.comment_count),
            shareCount: this.toNumber(stat.share_count),
            fetchedAt: new Date().toISOString(),
        };
    }

    /** 查询账号数据：粉丝数/视频总数 */
    async getAccountAnalytics(account: PublishAccountContext): Promise<PlatformAccountAnalytics> {
        if (!account.accessToken || !account.openId) {
            throw new BadRequestException('抖音账号数据查询失败：账号缺少 accessToken 或 openId');
        }
        const res = await firstValueFrom(
            this.httpService.get('https://open.douyin.com/user/info/', {
                params: { open_id: account.openId, access_token: account.accessToken },
                headers: { 'Content-Type': 'application/json' },
                timeout: 15000,
                validateStatus: () => true,
            }),
        );

        const errCode = res.data?.data?.error_code;
        if (errCode && errCode !== 0) {
            throw new Error(`抖音用户信息查询失败: ${res.data?.data?.description || errCode}`);
        }
        const user = res.data?.data || {};

        return {
            followerCount: this.toNumber(user.follower_count),
            followingCount: this.toNumber(user.following_count),
            totalPostCount: this.toNumber(user.aweme_count),
            totalLikeCount: this.toNumber(user.favoriting_count),
            fetchedAt: new Date().toISOString(),
        };
    }

    /**
     * 旧版兼容方法：返回原始账号数据（供 analytics 模块使用）
     * 设计意图：保持与旧版 PlatformAdapter 接口的兼容性，避免破坏 analytics-sync/data-tracking 调用方
     */
    async getAccountData(accountId: string, accessToken: string): Promise<Record<string, unknown>> {
        const res = await firstValueFrom(
            this.httpService.get('https://open.douyin.com/user/info/', {
                params: { open_id: accountId, access_token: accessToken },
                headers: { 'Content-Type': 'application/json' },
                timeout: 15000,
                validateStatus: () => true,
            }),
        );
        const errCode = res.data?.data?.error_code;
        if (errCode && errCode !== 0) {
            throw new Error(`抖音用户信息查询失败: ${res.data?.data?.description || errCode}`);
        }
        return res.data?.data || {};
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
            canCollectCompetitorData: true,
            canManageComments: true,
            canAutoReply: true,
            maxTitleLength: 55,
            maxBodyLength: 5000,
            supportedFormats: ['mp4', 'webm'],
            requiresOAuth: true,
            requiresEnterpriseVerification: false,
        };
    }
}
