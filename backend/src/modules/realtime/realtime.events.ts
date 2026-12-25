/**
 * 实时推送事件常量枚举
 *
 * 设计意图：
 *   1. 集中定义所有实时事件名，避免魔法字符串导致的拼写错误
 *   2. 与前端约定的事件名保持严格一致（前后端契约）
 *   3. 枚举值采用 snake_case，与 WebSocket 事件命名约定保持一致
 *
 * 事件清单：
 *   - ai_generation_progress：AI 生成进度（0-100%）
 *   - ai_generation_complete：AI 生成完成
 *   - ai_generation_failed：AI 生成失败
 *   - notification_new：新通知
 *   - message_new：客服新消息
 *   - account_status_change：账号状态变更
 *   - review_status_change：审核状态变更
 *   - task_status_change：任务状态变更
 *
 * 信息时效：截至 2026-07-19
 */
export enum RealtimeEvent {
  /** AI 生成进度（payload: { jobId, progress, stage, message? }） */
  AI_GENERATION_PROGRESS = 'ai_generation_progress',
  /** AI 生成完成（payload: { jobId, result }） */
  AI_GENERATION_COMPLETE = 'ai_generation_complete',
  /** AI 生成失败（payload: { jobId, error }） */
  AI_GENERATION_FAILED = 'ai_generation_failed',
  /** 新通知（payload: { id, type, title, content, createdAt }） */
  NOTIFICATION_NEW = 'notification_new',
  /** 客服新消息（payload: { messageId, conversationId, content, from }） */
  MESSAGE_NEW = 'message_new',
  /** 账号状态变更（payload: { accountId, platform, oldStatus, newStatus }） */
  ACCOUNT_STATUS_CHANGE = 'account_status_change',
  /** 审核状态变更（payload: { reviewId, oldStatus, newStatus, comment? }） */
  REVIEW_STATUS_CHANGE = 'review_status_change',
  /** 任务状态变更（payload: { taskId, oldStatus, newStatus, message? }） */
  TASK_STATUS_CHANGE = 'task_status_change',
}
