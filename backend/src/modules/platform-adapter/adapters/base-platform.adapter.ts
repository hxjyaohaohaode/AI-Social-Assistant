import { Logger } from '@nestjs/common';
import {
  PlatformAdapter,
  PlatformCapabilities,
  PublishContentInput,
  PublishAccountContext,
  PublishResult,
  OAuthCallbackResult,
} from '../interfaces/platform-adapter.interface';

/**
 * 平台适配器抽象基类
 * 子类需实现 OAuth 授权、内容发布、数据回流等具体平台逻辑
 */
export abstract class BasePlatformAdapter implements PlatformAdapter {
  abstract readonly platform: 'douyin' | 'xiaohongshu' | 'wechat_channel';
  protected readonly logger: Logger;

  constructor(name: string) {
    this.logger = new Logger(name);
  }

  // ============ OAuth 授权能力（子类必须实现） ============
  abstract generateAuthUrl(userId: string): Promise<string>;
  abstract handleCallback(code: string, state: string): Promise<OAuthCallbackResult>;
  abstract refreshAccessToken(refreshToken: string): Promise<{
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
  }>;

  // ============ 发布能力（子类必须实现） ============
  abstract publish(content: PublishContentInput, account: PublishAccountContext): Promise<PublishResult>;
  abstract validateContent(content: PublishContentInput): Promise<{ valid: boolean; errors: string[] }>;
  abstract getPreview(
    content: PublishContentInput,
    account: PublishAccountContext,
  ): Promise<Record<string, unknown>>;

  // ============ 能力检测 ============
  abstract getCapabilities(): PlatformCapabilities;
}
