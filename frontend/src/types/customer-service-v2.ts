/**
 * 智能客服 V2 前端类型定义
 *
 * 设计意图：
 *   1. 与后端 customer-service 模块的 SessionEntity / MessageEntity 字段一一对应
 *   2. 命名为 v2 以避免与旧版 ai-customer-service 模块的类型冲突
 *   3. 提供完整类型安全，禁止 any
 *
 * 后端实体来源：
 *   - backend/src/modules/customer-service/entities/session.entity.ts
 *   - backend/src/modules/customer-service/entities/message.entity.ts
 *
 * 信息时效：截至 2026-07-15
 */

/** 会话状态：active(AI 自动回复) / waiting(等待接管) / agent(人工接管) / closed(已关闭) */
export type SessionStatus = 'active' | 'waiting' | 'agent' | 'closed';

/** 消息类型：text / image / video / audio / file / system */
export type MessageType = 'text' | 'image' | 'video' | 'audio' | 'file' | 'system';

/** 消息方向：inbound(客户发来) / outbound(我方发出) */
export type MessageDirection = 'inbound' | 'outbound';

/** 平台标识：douyin / xiaohongshu / wechat_channel / wechat / weibo / kuaishou 等 */
export type SessionPlatform = string;

/** 会话实体（与后端 SessionEntity 对齐） */
export interface Session {
  id: string;
  platform: SessionPlatform;
  sourceUserId: string;
  sourceUserName: string | null;
  customerId: string | null;
  status: SessionStatus;
  assignedAgent: string | null;
  unreadCount: number;
  lastMessageAt: string | null;
  lastMessagePreview: string | null;
  createdAt: string;
  updatedAt: string;
}

/** 消息实体（与后端 MessageEntity 对齐） */
export interface ChatMessage {
  id: string;
  sessionId: string;
  platform: string;
  sourceUserId: string;
  sourceUserName: string | null;
  content: string;
  messageType: MessageType;
  direction: MessageDirection;
  aiReply: boolean;
  agentHandled: boolean;
  handledBy: string | null;
  externalMessageId: string | null;
  createdAt: string;
}

/** 会话列表查询参数 */
export interface SessionListParams {
  platform?: string;
  status?: SessionStatus;
  keyword?: string;
  page?: number;
  pageSize?: number;
}

/** 发送消息参数（与后端 SendMessageDto 对齐，conversationId 仅用于构造 URL） */
export interface SendMessageParams {
  sessionId: string;
  content: string;
  messageType?: MessageType;
  /** 是否由人工客服发送（默认 true，触发自动接管） */
  agentHandled?: boolean;
}

/** 会话状态查询结果 */
export interface SessionStatusResult {
  sessionId: string;
  status: SessionStatus;
  assignedAgent: string | null;
  unreadCount: number;
  lastMessageAt: string | null;
  description: string;
}

/** 分页结果：会话列表 */
export interface PaginatedSessions {
  items: Session[];
  total: number;
}

/** 分页结果：消息列表 */
export interface PaginatedMessages {
  items: ChatMessage[];
  total: number;
  hasMore: boolean;
}
