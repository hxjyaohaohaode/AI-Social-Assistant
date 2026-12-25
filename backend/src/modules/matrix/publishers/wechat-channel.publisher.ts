import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { ConfigService } from '@nestjs/config';
import { PlatformPublisher } from './platform-publisher.interface';

/** 视频号内容约束 */
const WCH_LIMITS = {
  DESCRIPTION_MAX_LENGTH: 1000,
  VIDEO_MAX_DURATION: 1800, // 30分钟
  RECOMMENDED_DURATION: 60,  // 推荐1分钟以内
};

@Injectable()
export class WechatChannelPublisher implements PlatformPublisher {
  readonly platform = 'wechat_channel' as const;
  private readonly logger = new Logger(WechatChannelPublisher.name);

  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
  ) {}

  async publish(
    content: Record<string, unknown>,
    account: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const title = (content.title as string) || '';
    const body = (content.body as string) || '';
    const videoUrl = (content.videoUrl as string) || '';
    const coverUrl = (content.coverUrl as string) || '';
    const tags = (content.tags as string[]) || (content.hashtags as string[]) || [];

    this.logger.log(`视频号发布: title="${title.substring(0, 30)}", account=${account.platformUserId || account.id}`);

    // 1. 内容校验
    const validation = await this.validateContent({ title, body, videoUrl });
    if (!validation.valid) {
      return {
        success: false,
        platform: 'wechat_channel',
        status: 'validation_failed',
        errors: validation.errors,
        message: `内容校验失败: ${validation.errors.join('; ')}`,
      };
    }

    // 2. 策略1：企业微信获客助手 API（需蓝V认证）
    const hasEnterpriseWechat = account.hasEnterpriseWechat as boolean;
    const enterpriseCorpId = account.enterpriseCorpId as string;
    const enterpriseAgentId = account.enterpriseAgentId as string;

    if (hasEnterpriseWechat && enterpriseCorpId) {
      try {
        return await this.publishViaEnterprise(account, { title, body, videoUrl, coverUrl, tags });
      } catch (err) {
        this.logger.warn(`企业微信发布失败，降级到 RPA: ${(err as Error).message}`);
      }
    }

    // 3. 策略2：RPA 云手机自动化
    const rpaAvailable = await this.checkRpaAvailability();
    if (rpaAvailable) {
      return this.publishViaRpa(account, { title, body, videoUrl, coverUrl, tags });
    }

    // 4. 策略3：手动发布指引（含企微获客组件提示）
    return {
      success: true,
      platform: 'wechat_channel',
      postId: `wch_manual_${Date.now()}`,
      postUrl: '',
      status: 'pending_manual',
      message: '视频号需手动发布，请使用视频号助手或微信APP发布',
      needsManualPublish: true,
      manualGuide: {
        steps: [
          '1. 打开视频号助手 (channels.weixin.qq.com) 或微信发现页→视频号',
          '2. 点击右上角"发表视频"',
          `3. 上传视频文件${videoUrl ? ` (URL: ${videoUrl})` : ''}`,
          `4. 填写描述: ${title.substring(0, 30)}`,
          '5. 添加话题标签和位置信息',
          hasEnterpriseWechat ? '6. 挂载企业微信获客组件（已开通）' : '6. 建议开通企业微信获客组件以提升转化',
          '7. 设置封面图后点击"发表"',
        ],
        contentPackage: { title, body, videoUrl, coverUrl, tags },
        enterpriseWechatHint: hasEnterpriseWechat
          ? '企业微信获客组件可用，发布时可挂载企微名片'
          : '建议完成蓝V认证并开通企业微信获客组件',
      },
    };
  }

  // ==================== 企业微信发布 ====================

  private async publishViaEnterprise(
    account: Record<string, unknown>,
    content: { title: string; body: string; videoUrl: string; coverUrl: string; tags: string[] },
  ): Promise<Record<string, unknown>> {
    const corpId = account.enterpriseCorpId as string;
    const agentSecret = account.enterpriseAgentSecret as string;

    // 获取 access_token
    const tokenResponse = await firstValueFrom(
      this.httpService.get('https://qyapi.weixin.qq.com/cgi-bin/gettoken', {
        params: { corpid: corpId, corpsecret: agentSecret },
        timeout: 10000,
      }),
    );

    const accessToken = tokenResponse.data?.access_token;
    if (!accessToken) {
      throw new Error(`获取企业微信 token 失败: ${JSON.stringify(tokenResponse.data)}`);
    }

    // 创建获客组件任务（通过企业微信外部联系人获客）
    const result = await firstValueFrom(
      this.httpService.post(
        `https://qyapi.weixin.qq.com/cgi-bin/externalcontact/customer_acquisition/create_link?access_token=${accessToken}`,
        {
          link_name: content.title.substring(0, 30),
          range: { user_list: [account.platformUserId || ''] },
          skip_verify: true,
        },
        { timeout: 10000 },
      ),
    );

    if (result.data?.errcode === 0) {
      const linkId = result.data?.link?.link_id || '';
      this.logger.log(`企业微信获客链接创建成功: linkId=${linkId}`);

      return {
        success: true,
        platform: 'wechat_channel',
        postId: `wch_ent_${Date.now()}`,
        postUrl: '',
        status: 'pending_manual',
        message: '企业微信获客组件已创建，请在视频号发布时挂载',
        enterpriseData: {
          linkId,
          qrCode: `https://qyapi.weixin.qq.com/cgi-bin/externalcontact/customer_acquisition/get_qrcode?access_token=${accessToken}&link_id=${linkId}`,
        },
      };
    }

    throw new Error(`企业微信获客创建失败: ${result.data?.errmsg || '未知错误'}`);
  }

  // ==================== RPA 发布 ====================

  private async checkRpaAvailability(): Promise<boolean> {
    const rpaUrl = this.configService.get<string>('WECHAT_RPA_QUEUE_URL', '');
    if (!rpaUrl) return false;

    try {
      const result = await firstValueFrom(
        this.httpService.get(`${rpaUrl}/health`, { timeout: 5000 }),
      );
      return result.status === 200;
    } catch {
      return false;
    }
  }

  private publishViaRpa(
    account: Record<string, unknown>,
    content: { title: string; body: string; videoUrl: string; coverUrl: string; tags: string[] },
  ): Record<string, unknown> {
    // 提交任务到 RPA 队列
    this.submitRpaTask(account, content).catch((err) =>
      this.logger.error(`视频号 RPA 任务提交失败: ${(err as Error).message}`),
    );

    return {
      success: true,
      platform: 'wechat_channel',
      postId: `wch_rpa_${Date.now()}`,
      postUrl: '',
      status: 'queued_for_rpa',
      message: '已加入视频号RPA发布队列，请确保云手机环境正常',
      estimatedTime: '10-20分钟（视频较大可能更久）',
    };
  }

  private async submitRpaTask(
    account: Record<string, unknown>,
    content: { title: string; body: string; videoUrl: string; coverUrl: string; tags: string[] },
  ): Promise<void> {
    const rpaUrl = this.configService.get<string>('WECHAT_RPA_QUEUE_URL', '');
    if (!rpaUrl) return;

    await firstValueFrom(
      this.httpService.post(
        `${rpaUrl}/tasks`,
        {
          platform: 'wechat_channel',
          action: 'publish_video',
          payload: {
            title: content.title,
            description: content.body,
            video_url: content.videoUrl,
            cover_url: content.coverUrl,
            tags: content.tags,
            account_id: account.id,
          },
          priority: 'normal',
          created_at: new Date().toISOString(),
        },
        { timeout: 10000 },
      ),
    );
    this.logger.log(`视频号 RPA 任务已提交`);
  }

  // ==================== 内容校验 ====================

  async validateContent(content: Record<string, unknown>): Promise<{ valid: boolean; errors: string[] }> {
    const errors: string[] = [];
    const title = (content.title as string) || '';
    const body = (content.body as string) || '';
    const videoUrl = (content.videoUrl as string) || '';

    if (!title || title.trim().length === 0) {
      errors.push('视频号描述不能为空');
    } else if (title.length > WCH_LIMITS.DESCRIPTION_MAX_LENGTH) {
      errors.push(`视频号描述不能超过${WCH_LIMITS.DESCRIPTION_MAX_LENGTH}字`);
    }

    if (!videoUrl) {
      errors.push('视频号必须上传视频文件');
    }

    // 格式校验
    if (videoUrl && videoUrl.match(/\.avi$/i)) {
      errors.push('视频号不支持 AVI 格式，请使用 MP4 格式');
    }

    // 时长建议
    const videoDuration = content.videoDuration as number | undefined;
    if (videoDuration && videoDuration > WCH_LIMITS.VIDEO_MAX_DURATION) {
      errors.push(`视频时长超过${WCH_LIMITS.VIDEO_MAX_DURATION}秒限制`);
    }

    return { valid: errors.length === 0, errors };
  }

  async getPreview(
    content: Record<string, unknown>,
    account?: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const hasEnterprise = account?.hasEnterpriseWechat as boolean;

    return {
      platform: 'wechat_channel',
      displayName: '微信视频号',
      title: content.title,
      description: content.body,
      videoUrl: content.videoUrl,
      coverUrl: content.coverUrl,
      tags: content.tags || [],
      constraints: {
        maxDescriptionLength: 1000,
        maxDuration: 1800,
        recommendedDuration: 60,
        supportedFormats: ['mp4', 'mov', 'm4v'],
        requiresVideo: true,
        supportsEnterpriseComponent: hasEnterprise || false,
      },
      features: {
        enterpriseWechat: hasEnterprise
          ? { available: true, hint: '发布时可挂载企业微信获客组件' }
          : { available: false, hint: '完成蓝V认证可开通企业微信获客组件' },
        liveStream: { available: true, hint: '支持直播带货' },
        shopLink: { available: true, hint: '可挂载微信小商店链接' },
      },
    };
  }
}
