import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom } from 'rxjs';

@Injectable()
export class DouyinApiCollectorService {
  private readonly logger = new Logger(DouyinApiCollectorService.name);

  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
  ) {}

  /**
   * 通过抖音开放平台API搜索视频
   * 需要企业号OAuth授权
   */
  async searchVideos(params: {
    keyword: string;
    count?: number;
    cursor?: number;
    accessToken: string;
  }): Promise<{
    list: Array<{
      videoId: string;
      title: string;
      cover: string;
      duration: number;
      createTime: number;
      authorName: string;
      authorId: string;
      diggCount: number;
      commentCount: number;
      shareCount: number;
      playCount: number;
    }>;
    cursor: number;
    hasMore: boolean;
  }> {
    try {
      const response = await firstValueFrom(
        this.httpService.get('https://open.douyin.com/api/v2/video/search/', {
          params: {
            keyword: params.keyword,
            count: params.count || 20,
            cursor: params.cursor || 0,
          },
          headers: {
            'access-token': params.accessToken,
          },
          timeout: 15000,
        }),
      );

      const data = response.data;
      if (data.data && data.data.error_code !== 0) {
        this.logger.warn(`抖音搜索API返回错误: ${data.data.description}`);
        return { list: [], cursor: 0, hasMore: false };
      }

      const list = (data.data?.list || []).map((item: Record<string, unknown>) => ({
        videoId: item.item_id as string,
        title: item.title as string || '',
        cover: (item.cover as Record<string, string>)?.url_list?.[0] || '',
        duration: item.duration as number || 0,
        createTime: item.create_time as number || 0,
        authorName: (item.author as Record<string, string>)?.nickname || '',
        authorId: (item.author as Record<string, string>)?.uid || '',
        diggCount: (item.statistics as Record<string, number>)?.digg_count || 0,
        commentCount: (item.statistics as Record<string, number>)?.comment_count || 0,
        shareCount: (item.statistics as Record<string, number>)?.share_count || 0,
        playCount: (item.statistics as Record<string, number>)?.play_count || 0,
      }));

      return {
        list,
        cursor: data.data?.cursor || 0,
        hasMore: data.data?.has_more || false,
      };
    } catch (error) {
      this.logger.error(`抖音搜索API调用失败: ${(error as Error).message}`);
      return { list: [], cursor: 0, hasMore: false };
    }
  }

  /**
   * 获取抖音热搜榜
   */
  async getHotSearch(accessToken: string): Promise<Array<{
    word: string;
    hotValue: number;
    trend: number;
  }>> {
    try {
      const response = await firstValueFrom(
        this.httpService.get('https://open.douyin.com/hotsearch/trending/', {
          headers: { 'access-token': accessToken },
          timeout: 10000,
        }),
      );

      return ((response.data?.data?.list) || []).map((item: Record<string, unknown>) => ({
        word: item.word as string,
        hotValue: item.hot_value as number || 0,
        trend: item.trend as number || 0,
      }));
    } catch (error) {
      this.logger.error(`获取抖音热搜失败: ${(error as Error).message}`);
      return [];
    }
  }

  /**
   * 获取授权账号的视频列表
   */
  async getAccountVideos(params: {
    accessToken: string;
    openId: string;
    cursor?: number;
    count?: number;
  }): Promise<{
    list: Array<Record<string, unknown>>;
    cursor: number;
    hasMore: boolean;
  }> {
    try {
      const response = await firstValueFrom(
        this.httpService.get('https://open.douyin.com/api/v2/video/list/', {
          params: {
            open_id: params.openId,
            cursor: params.cursor || 0,
            count: params.count || 20,
          },
          headers: { 'access-token': params.accessToken },
          timeout: 15000,
        }),
      );

      return {
        list: response.data?.data?.list || [],
        cursor: response.data?.data?.cursor || 0,
        hasMore: response.data?.data?.has_more || false,
      };
    } catch (error) {
      this.logger.error(`获取账号视频列表失败: ${(error as Error).message}`);
      return { list: [], cursor: 0, hasMore: false };
    }
  }
}
