import { get, post } from './api';
import type {
  Session,
  ChatMessage,
  SessionListParams,
  SendMessageParams,
  SessionStatusResult,
  PaginatedSessions,
  PaginatedMessages,
} from '@/types/customer-service-v2';

/**
 * 智能客服 V2 服务层
 *
 * 设计意图：
 *   1. 与后端 customer-service 模块 controller 路径完全对齐
 *   2. 命名为 v2 以避免与旧版 customer-service.ts（指向 ai-customer-service 模块）冲突
 *   3. 所有函数均返回 ApiResponse<T>，由调用方处理 .data 字段
 *
 * 后端 API 路径来源：backend/src/modules/customer-service/customer-service.controller.ts
 * 路由前缀：/api/customer-service
 *
 * 信息时效：截至 2026-07-15
 */

/** 路径前缀：与后端 customer-service 模块 controller 对齐 */
const BASE = '/customer-service';

/** 获取会话列表（支持平台/状态/关键词筛选） */
export function getSessions(params: SessionListParams) {
  return get<PaginatedSessions>(`${BASE}/sessions`, { params });
}

/** 获取会话详情 */
export function getSession(sessionId: string) {
  return get<Session>(`${BASE}/sessions/${sessionId}`);
}

/** 获取会话消息列表（按时间正序） */
export function getSessionMessages(sessionId: string, page = 1, pageSize = 50) {
  return get<PaginatedMessages>(
    `${BASE}/sessions/${sessionId}/messages`,
    { params: { page, pageSize } },
  );
}

/**
 * 客服发送消息
 *
 * 后端语义：若会话处于 active 状态，发送消息将自动切换为人工接管。
 * 因此前端发送消息后无需额外调用 takeover 接口。
 */
export function sendMessage(params: SendMessageParams) {
  return post<ChatMessage>(
    `${BASE}/sessions/${params.sessionId}/messages`,
    {
      content: params.content,
      messageType: params.messageType,
      agentHandled: params.agentHandled ?? true,
    },
  );
}

/** 标记会话为已读（清零未读计数） */
export function markSessionAsRead(sessionId: string) {
  return post<{ success: boolean }>(`${BASE}/sessions/${sessionId}/read`);
}

/** 生成并发送 AI 自动回复 */
export function sendAiReply(sessionId: string, reply?: string) {
  return post<ChatMessage>(
    `${BASE}/sessions/${sessionId}/ai-reply`,
    { reply },
  );
}

/** 预览 AI 生成的回复（不发送，仅返回内容） */
export function previewAiReply(sessionId: string) {
  return post<{ reply: string; session: Session }>(
    `${BASE}/sessions/${sessionId}/ai-reply/preview`,
  );
}

/** 人工接管会话（切换状态为 agent） */
export function takeoverSession(sessionId: string) {
  return post<Session>(`${BASE}/sessions/${sessionId}/takeover`);
}

/** 释放会话回 AI 处理（切换状态为 active） */
export function releaseSessionToAi(sessionId: string) {
  return post<Session>(`${BASE}/sessions/${sessionId}/release`);
}

/** 获取会话状态（AI/人工处理中/等待接管） */
export function getSessionStatus(sessionId: string) {
  return get<SessionStatusResult>(`${BASE}/sessions/${sessionId}/status`);
}

/** 关闭会话 */
export function closeSession(sessionId: string) {
  return post<Session>(`${BASE}/sessions/${sessionId}/close`);
}
