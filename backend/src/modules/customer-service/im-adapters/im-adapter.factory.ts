import { Injectable, Logger } from '@nestjs/common';
import {
  IMAdapter,
  ExternalConversation,
  ExternalMessage,
  IMAdapterNotConfiguredError,
} from './im-adapter.interface';

/**
 * 抖音 IM 适配器（空实现框架）
 *
 * 真实接入时需调用抖音开放平台「私信消息」相关接口：
 * - 拉取会话列表：GET /api/douyin/v1/im/conversations
 * - 拉取消息历史：GET /api/douyin/v1/im/messages
 * - 发送消息：POST /api/douyin/v1/im/send
 * 鉴权方式：Bearer Token（账号绑定后由 MatrixService 解密 accessToken）
 *
 * 当前空实现返回空列表，让上层逻辑能正常运行且不依赖外部 API。
 *
 * 迁移说明（2026-07-18）：本文件从 ai-customer-service 模块原样迁入。
 */
@Injectable()
export class DouyinIMAdapter implements IMAdapter {
  private readonly logger = new Logger(DouyinIMAdapter.name);
  readonly platform = 'douyin';

  async listConversations(_accountId: string, _cursor?: string): Promise<{ items: ExternalConversation[]; nextCursor?: string }> {
    this.logger.debug('[DouyinIM] listConversations 空实现，返回空列表');
    return { items: [] };
  }

  async getMessages(_accountId: string, _externalUserId: string, _limit?: number): Promise<ExternalMessage[]> {
    this.logger.debug('[DouyinIM] getMessages 空实现，返回空列表');
    return [];
  }

  async sendMessage(_accountId: string, _externalUserId: string, _content: string): Promise<string | null> {
    this.logger.warn('[DouyinIM] sendMessage 空实现，消息未真正发送到抖音平台');
    throw new IMAdapterNotConfiguredError(this.platform);
  }
}

/**
 * 小红书 IM 适配器（空实现框架）
 *
 * 真实接入需通过小红书 MCP 服务（XHS_MCP_URL）调用：
 * - get_conversations / get_messages / send_message
 * 当前空实现返回空列表。
 *
 * 迁移说明（2026-07-18）：本文件从 ai-customer-service 模块原样迁入。
 */
@Injectable()
export class XhsIMAdapter implements IMAdapter {
  private readonly logger = new Logger(XhsIMAdapter.name);
  readonly platform = 'xiaohongshu';

  async listConversations(_accountId: string, _cursor?: string): Promise<{ items: ExternalConversation[]; nextCursor?: string }> {
    this.logger.debug('[XhsIM] listConversations 空实现，返回空列表');
    return { items: [] };
  }

  async getMessages(_accountId: string, _externalUserId: string, _limit?: number): Promise<ExternalMessage[]> {
    this.logger.debug('[XhsIM] getMessages 空实现，返回空列表');
    return [];
  }

  async sendMessage(_accountId: string, _externalUserId: string, _content: string): Promise<string | null> {
    this.logger.warn('[XhsIM] sendMessage 空实现，消息未真正发送到小红书平台');
    throw new IMAdapterNotConfiguredError(this.platform);
  }
}

/**
 * 视频号 IM 适配器（空实现框架）
 *
 * 视频号无公开 IM API，仅企业微信渠道可获取有限消息。
 * 当前空实现返回空列表。
 *
 * 迁移说明（2026-07-18）：本文件从 ai-customer-service 模块原样迁入。
 */
@Injectable()
export class WechatIMAdapter implements IMAdapter {
  private readonly logger = new Logger(WechatIMAdapter.name);
  readonly platform = 'wechat_channel';

  async listConversations(_accountId: string, _cursor?: string): Promise<{ items: ExternalConversation[]; nextCursor?: string }> {
    this.logger.debug('[WechatIM] listConversations 空实现，返回空列表');
    return { items: [] };
  }

  async getMessages(_accountId: string, _externalUserId: string, _limit?: number): Promise<ExternalMessage[]> {
    this.logger.debug('[WechatIM] getMessages 空实现，返回空列表');
    return [];
  }

  async sendMessage(_accountId: string, _externalUserId: string, _content: string): Promise<string | null> {
    this.logger.warn('[WechatIM] sendMessage 空实现，消息未真正发送到视频号平台');
    throw new IMAdapterNotConfiguredError(this.platform);
  }
}

/**
 * IM 适配器工厂
 *
 * 设计意图：根据平台标识返回对应的 IMAdapter 实例，
 * 上层服务无需关心具体平台实现，符合依赖倒置原则。
 *
 * 使用 NestJS 依赖注入：构造函数注入三个适配器，
 * 通过 getAdapter(platform) 分发。
 *
 * 迁移说明（2026-07-18）：本文件从 ai-customer-service 模块原样迁入。
 */
@Injectable()
export class IMAdapterFactory {
  private readonly logger = new Logger(IMAdapterFactory.name);
  private readonly adapterMap: Map<string, IMAdapter>;

  constructor(
    private readonly douyinAdapter: DouyinIMAdapter,
    private readonly xhsAdapter: XhsIMAdapter,
    private readonly wechatAdapter: WechatIMAdapter,
  ) {
    this.adapterMap = new Map<string, IMAdapter>([
      [douyinAdapter.platform, douyinAdapter],
      [xhsAdapter.platform, xhsAdapter],
      [wechatAdapter.platform, wechatAdapter],
    ]);
    this.logger.log('IMAdapterFactory 已初始化，支持平台：douyin / xiaohongshu / wechat_channel');
  }

  /**
   * 获取指定平台的适配器
   * @param platform 平台标识
   * @returns 适配器实例，未找到时返回 null（上层应回退到本地数据库）
   */
  getAdapter(platform: string): IMAdapter | null {
    return this.adapterMap.get(platform) ?? null;
  }

  /** 列出所有已注册平台 */
  getSupportedPlatforms(): string[] {
    return Array.from(this.adapterMap.keys());
  }
}
