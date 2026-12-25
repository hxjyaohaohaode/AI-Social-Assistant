import { Injectable } from '@nestjs/common';
import { PlatformPublisher } from './platform-publisher.interface';
import { DouyinPublisher } from './douyin.publisher';
import { XiaohongshuPublisher } from './xiaohongshu.publisher';
import { WechatChannelPublisher } from './wechat-channel.publisher';

@Injectable()
export class PublisherFactory {
  private readonly publishers: Map<string, PlatformPublisher> = new Map();

  constructor(
    private readonly douyinPublisher: DouyinPublisher,
    private readonly xiaohongshuPublisher: XiaohongshuPublisher,
    private readonly wechatChannelPublisher: WechatChannelPublisher,
  ) {
    this.register('douyin', douyinPublisher);
    this.register('xiaohongshu', xiaohongshuPublisher);
    this.register('wechat_channel', wechatChannelPublisher);
  }

  register(platform: string, publisher: PlatformPublisher): void {
    this.publishers.set(platform, publisher);
  }

  getPublisher(platform: string): PlatformPublisher {
    const publisher = this.publishers.get(platform);
    if (!publisher) {
      throw new Error(`不支持的平台: ${platform}`);
    }
    return publisher;
  }

  getSupportedPlatforms(): string[] {
    return Array.from(this.publishers.keys());
  }
}
