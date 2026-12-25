/**
 * IM 平台适配器接口定义
 *
 * 设计意图：为抖音、小红书、视频号等平台的 IM 消息提供统一抽象，
 * 让 customer-service 模块可以透明地从真实平台拉取会话与消息，
 * 而非仅依赖本地数据库。
 *
 * 每个平台适配器实现此接口，由 IMAdapterFactory 根据 platform 字段分发。
 * 适配器内部封装各平台开放 API 的鉴权、限流、错误重试等细节。
 *
 * 迁移说明（2026-07-18）：本文件从 ai-customer-service 模块原样迁入，
 * 保留 IM 适配器框架以备未来集成至 customer-service 的会话查询链路。
 */

/** 外部平台会话（来自平台 IM API） */
export interface ExternalConversation {
  /** 平台标识：douyin / xiaohongshu / wechat_channel */
  platform: string;
  /** 平台侧的用户唯一 ID */
  externalUserId: string;
  /** 用户昵称（可能为空） */
  userName?: string;
  /** 最后一条消息预览 */
  lastMessage?: string;
  /** 最后消息时间（ISO 8601） */
  lastMessageAt?: string;
  /** 未读消息数 */
  unreadCount?: number;
}

/** 外部平台消息（来自平台 IM API） */
export interface ExternalMessage {
  /** 消息 ID（平台侧） */
  externalMessageId: string;
  /** 发送者 ID */
  externalUserId: string;
  /** 是否为客服发出 */
  isFromAgent: boolean;
  /** 消息内容 */
  content: string;
  /** 消息时间（ISO 8601） */
  timestamp: string;
}

/**
 * IM 适配器接口
 *
 * 各平台适配器必须实现此接口。当前为空实现框架，
 * 真实接入时填充各平台的 OAuth/AccessToken 鉴权与 API 调用。
 */
export interface IMAdapter {
  /** 平台标识 */
  readonly platform: string;

  /**
   * 拉取指定账号下的会话列表
   * @param accountId 本地账号 ID（用于查找平台凭证）
   * @param cursor 分页游标（可选）
   * @returns 外部会话列表
   */
  listConversations(accountId: string, cursor?: string): Promise<{
    items: ExternalConversation[];
    nextCursor?: string;
  }>;

  /**
   * 拉取指定会话的消息历史
   * @param accountId 本地账号 ID
   * @param externalUserId 平台侧用户 ID
   * @param limit 最大条数
   */
  getMessages(accountId: string, externalUserId: string, limit?: number): Promise<ExternalMessage[]>;

  /**
   * 向指定用户发送消息
   * @returns 平台侧消息 ID（成功）或 null（失败）
   */
  sendMessage(accountId: string, externalUserId: string, content: string): Promise<string | null>;
}

/** 适配器未配置或不可用时的错误 */
export class IMAdapterNotConfiguredError extends Error {
  constructor(platform: string) {
    super(`IM 适配器未配置：平台 ${platform} 的 IM 接入尚未实现。当前为空实现框架，请补充 OAuth 凭证与 API 调用。`);
    this.name = 'IMAdapterNotConfiguredError';
  }
}
