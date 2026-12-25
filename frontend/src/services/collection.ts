import { get, post, put, del } from './api';

export interface CollectionTask {
  id: string;
  name: string;
  platform: string;
  taskType: string;
  config: Record<string, unknown>;
  cozeWorkflowId?: string;
  scheduleCron?: string;
  isEnabled: boolean;
  lastRunAt?: string;
  nextRunAt?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CollectionTaskParams {
  name: string;
  platform: string;
  taskType: string;
  config: Record<string, unknown>;
  scheduleCron?: string;
  isEnabled?: boolean;
}

export interface CollectedContent {
  id: string;
  taskId: string;
  platform: string;
  platformContentId: string;
  authorId?: string;
  authorName?: string;
  authorAvatar?: string;
  title?: string;
  description?: string;
  coverUrl?: string;
  mediaUrls?: string[];
  mediaType?: 'image' | 'video' | 'mixed';
  duration?: number;
  metrics?: Record<string, unknown>;
  tags?: string[];
  topics?: string[];
  publishTime?: string;
  collectedAt: string;
}

export interface CollectionResultParams {
  page?: number;
  pageSize?: number;
  taskId?: string;
  platform?: string;
  keyword?: string;
  startDate?: string;
  endDate?: string;
}

export function getCollectionTasks(params?: { page?: number; pageSize?: number }) {
  return get<{ items: CollectionTask[]; total: number }>('/collection/tasks', { params });
}

export function getCollectionTask(id: string) {
  return get<CollectionTask>(`/collection/tasks/${id}`);
}

export function createCollectionTask(data: CollectionTaskParams) {
  return post<CollectionTask>('/collection/tasks', data);
}

export function updateCollectionTask(id: string, data: Partial<CollectionTaskParams>) {
  return put<CollectionTask>(`/collection/tasks/${id}`, data);
}

export function deleteCollectionTask(id: string) {
  return del<void>(`/collection/tasks/${id}`);
}

export function executeCollection(id: string) {
  return post<void>(`/collection/tasks/${id}/execute`);
}

export function getCollectionResults(params: CollectionResultParams) {
  return get<{ items: CollectedContent[]; total: number }>('/collection/results', { params });
}

/**
 * 获取单条采集内容详情
 * 设计意图：供"采集→选题/创作"链路在前端拉取完整记录用于预填表单
 */
export function getCollectionContent(id: string) {
  return get<CollectedContent>(`/collection/results/${id}`);
}

/**
 * 获取最近采集内容列表
 * 设计意图：选题/创作页"引用采集热点/参考"区域展示最近 N 条记录
 */
export function getRecentCollectionContents(limit = 10) {
  return get<{ items: CollectedContent[]; total: number }>('/collection/results', {
    params: { page: 1, pageSize: limit },
  });
}

export function getCollectionTrend() {
  return get<Array<{ date: string; count: number }>>('/collection/trend');
}

export function getSentimentSummary() {
  return get<{ total: number; platformBreakdown: Array<{ platform: string; count: number }> }>('/collection/sentiment-summary');
}
