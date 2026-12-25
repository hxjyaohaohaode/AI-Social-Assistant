import { get, post } from './api';
import type {
  ReviewTask,
  SubmitReviewParams,
  ReviewActionParams,
  ReviewStage,
} from '@/types/closed-loop';

/** 提交审核 */
export function submitReview(data: SubmitReviewParams) {
  return post<ReviewTask>('/review/submit', data);
}

/**
 * 获取待审核列表
 *
 * Task 16.3: 支持 stage 筛选参数（first/second/final）
 * 用于三级审核工作流页面按阶段过滤展示
 */
export function listPendingReview(params?: {
  page?: number;
  pageSize?: number;
  stage?: ReviewStage;
}) {
  return get<{ items: ReviewTask[]; total: number }>('/review/pending', { params });
}

/** 获取我的审核记录 */
export function listMyReview(params?: { page?: number; pageSize?: number }) {
  return get<{ items: ReviewTask[]; total: number }>('/review/my', { params });
}

/** 获取审核详情 */
export function getReviewTask(id: string) {
  return get<ReviewTask>(`/review/${id}`);
}

/** 触发 AI 审核 */
export function triggerAiReview(id: string) {
  return post<ReviewTask>(`/review/${id}/ai-review`);
}

/** 人工审核通过 */
export function approveReview(id: string, data?: ReviewActionParams) {
  return post<ReviewTask>(`/review/${id}/approve`, data);
}

/** 人工审核拒绝 */
export function rejectReview(id: string, data: ReviewActionParams) {
  return post<ReviewTask>(`/review/${id}/reject`, data);
}

/**
 * 打回重生成（调用 AI 重新生成，原内容保留为历史版本）
 *
 * 后端路由：POST /api/review/{id}/regenerate
 * [待后端实测验证] 假设后端在 review.controller.ts 提供该端点，触发后异步调用 AI 重新生成
 */
export function regenerateReview(id: string, data?: { comment?: string }) {
  return post<ReviewTask>(`/review/${id}/regenerate`, data);
}

/** 待审核内容数（用于侧边栏徽章） */
export function getPendingReviewCount() {
  return get<{ count: number }>('/review/pending-count');
}
