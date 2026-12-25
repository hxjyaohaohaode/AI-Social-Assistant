import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { ConfigService } from '@nestjs/config';
import { PlatformPublisher } from './platform-publisher.interface';

@Injectable()
export class DouyinPublisher implements PlatformPublisher {
  private readonly logger = new Logger(DouyinPublisher.name);
  private readonly clientKey: string;

  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
  ) {
    this.clientKey = this.configService.get<string>('DOUYIN_CLIENT_KEY', '');
  }

  async publish(
    content: Record<string, unknown>,
    account: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    try {
      const accessToken = account.accessToken as string;
      if (!accessToken) {
        throw new Error('账号缺少accessToken，请先完成OAuth授权');
      }

      const videoUrl = content.videoUrl as string;
      if (!videoUrl) {
        throw new Error('抖音发布需要视频URL');
      }

      const initResult = await firstValueFrom(
        // TODO: 待官方文档验证 https://developer.open-douyin.com/
        this.httpService.post(
          'https://open.douyin.com/api/douyin/v1/video/init_upload/',
          {
            video_url: videoUrl,
          },
          {
            headers: {
              Authorization: `Bearer ${accessToken}`,
            },
          },
        ),
      );

      const initData = initResult.data?.data;
      if (!initData?.video?.video_id) {
        throw new Error(initResult.data?.message || '视频初始化上传失败');
      }

      const publishResult = await firstValueFrom(
        // TODO: 待官方文档验证 https://developer.open-douyin.com/
        this.httpService.post(
          'https://open.douyin.com/api/douyin/v1/video/create_video/',
          {
            video_id: initData.video.video_id,
            text: content.title || content.body || '',
          },
          {
            headers: {
              Authorization: `Bearer ${accessToken}`,
            },
          },
        ),
      );

      const pubData = publishResult.data?.data;
      if (pubData?.item_id) {
        this.logger.log(`抖音视频发布成功: itemId=${pubData.item_id}`);
        return {
          platform: 'douyin',
          postId: pubData.item_id,
          postUrl: `https://www.douyin.com/video/${pubData.item_id}`,
          status: 'published',
        };
      }

      this.logger.warn(`抖音视频发布已提交，等待审核: ${JSON.stringify(publishResult.data)}`);
      return {
        platform: 'douyin',
        postId: pubData?.item_id || `dy_${Date.now()}`,
        status: 'under_review',
        message: publishResult.data?.message || '视频已提交，等待平台审核',
      };
    } catch (error) {
      this.logger.error(`抖音发布失败: ${(error as Error).message}`);
      throw error;
    }
  }

  async validateContent(content: Record<string, unknown>): Promise<{ valid: boolean; errors: string[] }> {
    const errors: string[] = [];
    if (!content.title && !content.body) {
      errors.push('抖音内容必须包含标题或正文');
    }
    if (content.title && (content.title as string).length > 55) {
      errors.push('抖音标题不能超过55字');
    }
    return { valid: errors.length === 0, errors };
  }

  async getPreview(content: Record<string, unknown>): Promise<Record<string, unknown>> {
    return {
      platform: 'douyin',
      title: content.title,
      body: content.body,
      hashtags: content.hashtags,
    };
  }
}
