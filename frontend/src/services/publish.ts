import { get, post } from './api';

export interface PublishTask {
  id: string;
  contentId: string;
  contentTitle?: string;
  accountId?: string;
  accountName?: string;
  platform: string;
  status: 'pending' | 'queued' | 'publishing' | 'published' | 'failed' | 'under_review' | 'scheduled';
  scheduledAt?: string;
  publishedAt?: string;
  platformPostId?: string;
  platformPostUrl?: string;
  errorMessage?: string;
  retryCount: number;
  createdBy?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface PublishParams {
  contentId: string;
  accountIds: string[];
  platform?: string;
  scheduledAt?: string;
}

export interface PublishRecordParams {
  page?: number;
  pageSize?: number;
  status?: string;
  platform?: string;
  startDate?: string;
  endDate?: string;
}

export function publishContent(data: PublishParams) {
  return post<PublishTask[]>('/publish/schedule', data);
}

export function getPublishRecords(params: PublishRecordParams) {
  return get<{ items: PublishTask[]; total: number }>('/publish/records', { params });
}

export function getPublishRecord(id: string) {
  return get<PublishTask>(`/publish/records/${id}`);
}

/** P1-4 修复：重试失败的发布任务 */
export function retryPublish(id: string) {
  return post<PublishTask>(`/publish/retry/${id}`, {});
}

/** P1-4 修复：删除发布记录 */
export function deleteRecord(id: string) {
  return post<{ success: boolean }>(`/publish/records/${id}/delete`, {});
}

// ============ Task 16.2 + 16.5: 平台推荐时间 + 结果回传 ============

/** 推荐发布时间窗口项 */
export interface RecommendedTimeSlot {
  time: string;
  score: number;
  reason: string;
}

/** 平台推荐时间响应 */
export interface RecommendedTimeResponse {
  items: Array<{
    platform: string;
    recommendedTimes: RecommendedTimeSlot[];
  }>;
}

/**
 * Task 16.2: 获取平台推荐发布时间窗口
 *
 * 对接后端 GET /api/publish/recommended-time
 * 返回各平台 Top3 最佳时段，含匹配度评分与理由
 */
export function getRecommendedTime(platform?: string) {
  return get<RecommendedTimeResponse>('/publish/recommended-time', { params: { platform } });
}

/**
 * Task 16.5: 平台发布结果回传
 *
 * 对接后端 POST /api/publish/:id/result
 * 供平台异步回调使用（如视频号/小红书审核完成后回传最终结果）
 */
export function reportPublishResult(
  id: string,
  data: {
    status: 'published' | 'failed' | 'under_review';
    platformPostId?: string;
    platformPostUrl?: string;
    errorMessage?: string;
  },
) {
  return post<PublishTask>(`/publish/${id}/result`, data);
}
