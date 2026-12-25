import { get, post, put, del } from './api';
import type { ApiResponse } from '@/types/api';
import type {
  ReviewReport,
  ReviewRequest,
  ScheduleReminderItem,
  ParsedSchedule,
  ScheduleNotification,
  OptimizedScheduleItem,
  TimelineGroup,
  HistorySearchResult,
  LearningProgress,
  PreferenceRule,
} from '@/components/SpriteAssistant/types';

// ============================================================
// Coze 多平台搜索（迁移自原 @/services/coze）
// 后端模块：backend/src/modules/sprite-assistant
// 端点前缀：/sprite-assistant/search/* 与 /sprite-assistant/coze/*
// ============================================================

/** 搜索平台类型，与后端 CozePlatform 保持一致 */
export type CozePlatform = 'xiaohongshu' | 'douyin' | 'web';

/** 单条搜索结果，与后端 SearchResult 保持一致 */
export interface SearchResult {
  id: string;
  platform: CozePlatform;
  title: string;
  author: string;
  content: string;
  likes: number;
  comments: number;
  shares?: number;
  saves?: number;
  publishedAt: string;
  url: string;
  thumbnail?: string;
  tags?: string[];
}

/** 多平台并行搜索结果：按平台分组 */
export type MultiPlatformSearchResult = Record<CozePlatform, SearchResult[]>;

/** 多平台搜索响应（含错误信息） */
export interface MultiPlatformSearchResponse {
  results: MultiPlatformSearchResult;
  errors: Partial<Record<CozePlatform, string>>;
}

/** 单平台搜索响应 */
export interface PlatformSearchResponse {
  items: SearchResult[];
  total: number;
  platform: CozePlatform;
}

/** Coze 配置（脱敏后返回前端） */
export interface CozeConfig {
  enabled: boolean;
  xiaohongshuWorkflowId: string;
  douyinWorkflowId: string;
  webHotspotWorkflowId: string;
  /** 掩码后的 token，如 "pat_****xyz" */
  apiTokenMasked: string;
  /** 是否已配置 token */
  hasToken: boolean;
  createdAt: string;
  updatedAt: string;
}

/** 更新 Coze 配置的请求体 */
export interface UpdateCozeConfigParams {
  /** 留空表示不更新（避免回显时空字段覆盖原值） */
  apiToken?: string;
  xiaohongshuWorkflowId?: string;
  douyinWorkflowId?: string;
  webHotspotWorkflowId?: string;
  enabled?: boolean;
}

/** 连通性测试响应 */
export interface CozeTestResult {
  success: boolean;
  message: string;
  details?: {
    debugUrl?: string;
    cost?: string;
  };
}

/** 平台搜索请求参数 */
export interface SearchParams {
  query: string;
  limit?: number;
}

/** 多平台搜索请求参数 */
export interface MultiSearchParams extends SearchParams {
  platforms: CozePlatform[];
}
// ============================================================
// Task 26: 自动审片（Auto Review）
// 后端模块：backend/src/modules/auto-review
// 端点前缀：/auto-review
// ============================================================

/** 执行自动审片（五维度评分） */
export function reviewAsset(data: ReviewRequest): Promise<ApiResponse<ReviewReport>> {
  return post<ReviewReport>('/auto-review/review', data);
}

/** 获取审片报告详情 */
export function getReviewReport(id: string): Promise<ApiResponse<ReviewReport>> {
  return get<ReviewReport>(`/auto-review/reports/${id}`);
}

/** 分页查询审片报告列表 */
export function listReviewReports(params?: {
  page?: number;
  pageSize?: number;
  assetId?: string;
  platform?: string;
}): Promise<ApiResponse<{ items: ReviewReport[]; total: number; page: number; pageSize: number }>> {
  return get('/auto-review/reports', { params });
}

// ============================================================
// Task 27: 日程提醒（Schedule Reminder）
// 后端模块：backend/src/modules/sprite-assistant
// 端点前缀：/sprite-assistant/schedule
// ============================================================

/** 自然语言解析为日程结构 */
export function parseSchedule(text: string): Promise<ApiResponse<ParsedSchedule>> {
  return post<ParsedSchedule>('/sprite-assistant/schedule/parse', { text });
}

/** 创建提醒 */
export function createReminder(data: {
  title: string;
  description?: string;
  dueAt: string;
  notifyBefore?: number;
  priority?: 'high' | 'medium' | 'low';
  relatedTaskId?: string;
  estimatedMinutes?: number;
}): Promise<ApiResponse<ScheduleReminderItem>> {
  return post<ScheduleReminderItem>('/sprite-assistant/schedule/reminders', data);
}

/** 获取用户提醒列表 */
export function listReminders(params?: {
  status?: string;
  priority?: string;
}): Promise<ApiResponse<ScheduleReminderItem[]>> {
  return get<ScheduleReminderItem[]>('/sprite-assistant/schedule/reminders', { params });
}

/** 更新提醒 */
export function updateReminder(
  id: string,
  data: Partial<{
    title: string;
    description: string;
    dueAt: string;
    notifyBefore: number;
    priority: 'high' | 'medium' | 'low';
    status: 'pending' | 'fired' | 'completed' | 'cancelled';
    estimatedMinutes: number;
  }>,
): Promise<ApiResponse<ScheduleReminderItem>> {
  return put<ScheduleReminderItem>(`/sprite-assistant/schedule/reminders/${id}`, data);
}

/** 删除提醒 */
export function deleteReminder(id: string): Promise<ApiResponse<{ ok: boolean }>> {
  return del<{ ok: boolean }>(`/sprite-assistant/schedule/reminders/${id}`);
}

/** 获取到期通知（前端轮询） */
export function getScheduleNotifications(): Promise<ApiResponse<ScheduleNotification[]>> {
  return get<ScheduleNotification[]>('/sprite-assistant/schedule/notifications');
}

/** 标记通知为已完成 */
export function completeScheduleNotification(id: string): Promise<ApiResponse<{ ok: boolean }>> {
  return post<{ ok: boolean }>(`/sprite-assistant/schedule/notifications/${id}/complete`);
}

/** AI 优化日程排序 */
export function optimizeSchedule(): Promise<ApiResponse<OptimizedScheduleItem[]>> {
  return post<OptimizedScheduleItem[]>('/sprite-assistant/schedule/optimize');
}

// ============================================================
// Task 28: 历史回溯审计（Audit）
// 后端模块：backend/src/modules/sprite-assistant
// 端点前缀：/sprite-assistant/audit
// ============================================================

/** 获取时间轴（按日期分组） */
export function getTimeline(params?: {
  startDate?: string;
  endDate?: string;
}): Promise<ApiResponse<TimelineGroup[]>> {
  return get<TimelineGroup[]>('/sprite-assistant/audit/timeline', { params });
}

/** 自然语言查询历史 */
export function searchHistory(query: string): Promise<ApiResponse<HistorySearchResult>> {
  return post<HistorySearchResult>('/sprite-assistant/audit/search', { query });
}

/** 记录交互历史（内部调用） */
export function recordInteraction(data: {
  sessionId?: string;
  actionType: 'query' | 'create' | 'operate' | 'analyze';
  input: string;
  output: string;
  metadata?: Record<string, unknown>;
  durationMs?: number;
}): Promise<ApiResponse<{ id: string }>> {
  return post<{ id: string }>('/sprite-assistant/audit/record', data);
}

// ============================================================
// Task 29: 反馈学习（Feedback Learning）
// 后端模块：backend/src/modules/sprite-assistant
// 端点前缀：/sprite-assistant/feedback
// ============================================================

/** 记录点赞/点踩反馈 */
export function recordFeedback(data: {
  messageId: string;
  feedbackType: 'like' | 'dislike';
  messageContent: string;
  responseContent: string;
  context?: Record<string, unknown>;
  comment?: string;
}): Promise<ApiResponse<{ id: string; learned: boolean }>> {
  return post<{ id: string; learned: boolean }>('/sprite-assistant/feedback', data);
}

/** 触发学习：从反馈中提取偏好规则 */
export function triggerFeedbackLearn(): Promise<ApiResponse<{ extractedRules: PreferenceRule[]; totalAnalyzed: number }>> {
  return post<{ extractedRules: PreferenceRule[]; totalAnalyzed: number }>('/sprite-assistant/feedback/learn');
}

/** 获取学习进度可视化数据 */
export function getLearningProgress(): Promise<ApiResponse<LearningProgress>> {
  return get<LearningProgress>('/sprite-assistant/feedback/progress');
}

// ============================================================
// Task 25: 记忆与知识系统（mem0 / context7 / graphrag / hermes）
// 后端模块：backend/src/modules/sprite-assistant
// 端点前缀：/sprite-assistant/memories
// ============================================================

/** Task 25.1: 语义检索相关记忆 */
export function searchMemories(query: string, limit?: number): Promise<ApiResponse<{
  items: Array<{
    id: string;
    content: string;
    memoryType: 'preference' | 'decision' | 'summary' | 'fact' | 'general';
    importance: number;
    createdAt: string;
    lastAccessedAt?: Date;
    score: number;
  }>;
  total: number;
}>> {
  return get('/sprite-assistant/memories/search', { params: { query, limit } });
}

/** Task 25.1: 获取记忆列表（关键字 + 类型过滤） */
export function listMemories(params?: {
  keyword?: string;
  memoryType?: string;
  limit?: number;
  offset?: number;
}): Promise<ApiResponse<{ items: Array<{ id: string; content: string; memoryType: string; importance: number; createdAt: string }>; total: number }>> {
  return get('/sprite-assistant/memories', { params });
}

/** Task 25.1: 添加记忆 */
export function addMemory(data: {
  content: string;
  memoryType?: 'preference' | 'decision' | 'summary' | 'fact' | 'general';
  metadata?: Record<string, unknown>;
  importance?: number;
}): Promise<ApiResponse<{ id: string }>> {
  return post<{ id: string }>('/sprite-assistant/memories', data);
}

/** Task 25.1: 删除记忆 */
export function deleteMemory(id: string): Promise<ApiResponse<{ ok: boolean }>> {
  return del<{ ok: boolean }>(`/sprite-assistant/memories/${id}`);
}

// ============================================================
// Coze 多平台搜索接口（迁移自原 @/services/coze）
// 后端模块：backend/src/modules/sprite-assistant
// 端点前缀：/sprite-assistant/search/* 与 /sprite-assistant/coze/*
//
// 迁移说明（2026-07-18）：
//   - 原 /coze/* 路径已迁移至 /sprite-assistant/search/* 与 /sprite-assistant/coze/*
//   - 类型定义与函数签名保持不变，仅更新请求路径
// ============================================================
/** 小红书搜索（必走 Coze） */
export function searchXiaohongshu(params: SearchParams): Promise<ApiResponse<PlatformSearchResponse>> {
  return post<PlatformSearchResponse>('/sprite-assistant/search/xiaohongshu', params);
}

/** 抖音搜索（走 Coze） */
export function searchDouyin(params: SearchParams): Promise<ApiResponse<PlatformSearchResponse>> {
  return post<PlatformSearchResponse>('/sprite-assistant/search/douyin', params);
}

/** 网络热点搜索（走 Coze） */
export function searchWebHotspot(params: SearchParams): Promise<ApiResponse<PlatformSearchResponse>> {
  return post<PlatformSearchResponse>('/sprite-assistant/search/web-hotspot', params);
}

/** 多平台并行搜索 + 结果分组 */
export function multiPlatformSearch(params: MultiSearchParams): Promise<ApiResponse<MultiPlatformSearchResponse>> {
  return post<MultiPlatformSearchResponse>('/sprite-assistant/search/multi', params);
}

/** 获取 Coze 配置（脱敏） */
export function getCozeConfig(): Promise<ApiResponse<CozeConfig>> {
  return get<CozeConfig>('/sprite-assistant/coze/config');
}

/** 更新 Coze 配置 */
export function updateCozeConfig(data: UpdateCozeConfigParams): Promise<ApiResponse<CozeConfig>> {
  return put<CozeConfig>('/sprite-assistant/coze/config', data);
}

/** 测试 Coze 连通性 */
export function testCozeConnection(): Promise<ApiResponse<CozeTestResult>> { return post<CozeTestResult>('/sprite-assistant/coze/test'); }
