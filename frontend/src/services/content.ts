import { get, post, put, del } from './api';
import api from './api';
import type { ApiResponse } from '@/types/api';
import type { Content, ContentVersion, ContentStat, ContentListParams, ContentCreateParams } from '@/types/content';

export function getContentList(params: ContentListParams) {
  return get<{ items: Content[]; total: number }>('/content', { params });
}

export function getContent(id: string) {
  return get<Content>(`/content/${id}`);
}

export function createContent(data: ContentCreateParams) {
  return post<Content>('/content', data);
}

export function updateContent(id: string, data: Partial<ContentCreateParams>) {
  return put<Content>(`/content/${id}`, data);
}

export function deleteContent(id: string) {
  return del<void>(`/content/${id}`);
}

export function getContentVersions(id: string) {
  return get<ContentVersion[]>(`/content/${id}/versions`);
}

export function getContentVersion(contentId: string, version: number) {
  return get<ContentVersion>(`/content/${contentId}/versions/${version}`);
}

export function getContentStats(id: string) {
  return get<ContentStat[]>(`/content/${id}/stats`);
}

// ============ 任务3：聚合详情（GET /content/:id/detail） ============

/**
 * 内容关联的发布记录（任务3）。
 * 与 PublishTask 类型互补，用于详情页聚合展示。
 */
export interface ContentPublishRecord {
  id: string;
  platform: string;
  accountId: string;
  accountDisplayName?: string;
  status: 'pending' | 'published' | 'failed' | 'scheduled' | 'cancelled';
  publishedAt?: string;
  scheduledAt?: string;
  errorMessage?: string;
  /** 平台返回的内容 URL（如抖音视频链接） */
  platformUrl?: string;
  /** 平台返回的内容 ID */
  platformContentId?: string;
  createdAt: string;
}

/** AI 生成历史记录 */
export interface ContentAIGenerationHistory {
  id: string;
  taskType: 'text' | 'image' | 'video' | 'audio' | 'multi_platform_adapt';
  model: string;
  status: 'success' | 'failed' | 'running' | 'cancelled';
  prompt?: string;
  outputSummary?: string;
  durationMs?: number;
  tokenCount?: number;
  cost?: number;
  createdAt: string;
}

/** 关联选题 */
export interface ContentRelatedTopic {
  id: string;
  title: string;
  status: 'idea' | 'planned' | 'in_progress' | 'completed' | 'archived';
  /** 关联关系说明（如「此内容由该选题衍生」） */
  relationNote?: string;
  createdAt: string;
}

/** 关联素材 */
export interface ContentRelatedAsset {
  id: string;
  type: 'image' | 'video';
  /** 缩略图 URL */
  thumbnailUrl?: string;
  /** 原文件 URL */
  fileUrl?: string;
  /** 关联关系（如「封面」/「配图」/「背景音乐」） */
  relation: 'cover' | 'inline' | 'background_music' | 'reference';
  tags?: string[];
  createdAt: string;
}

/** 审核记录 */
export interface ContentReviewRecord {
  id: string;
  /** 审核级别：初审/复审/终审 */
  level: 'initial' | 'review' | 'final';
  reviewer: string;
  /** 审核结果：pass / reject / pending */
  result: 'pass' | 'reject' | 'pending';
  /** 审核意见 */
  comment?: string;
  /** AI 自动审核报告 */
  autoReport?: {
    complianceScore?: number;
    issues?: string[];
  };
  reviewedAt: string;
}

/**
 * 任务3：内容聚合详情响应（GET /api/content/:id/detail）。
 *
 * 一次性返回内容相关的 8 类关联数据，避免详情页发起多次请求：
 *   1. content: 基本信息
 *   2. publishRecords: 发布记录
 *   3. stats: 数据回流（多平台累计）
 *   4. aiGenerationHistory: AI 生成历史
 *   5. relatedTopics: 关联选题
 *   6. relatedAssets: 关联素材
 *   7. reviewRecords: 审核记录
 *   8. versions: 版本历史
 *
 * 信息时效：截至 2026-07-19，对应后端 ContentController.getAggregatedDetail。
 */
export interface ContentAggregatedDetail {
  content: Content;
  publishRecords: ContentPublishRecord[];
  stats: ContentStat[];
  aiGenerationHistory: ContentAIGenerationHistory[];
  relatedTopics: ContentRelatedTopic[];
  relatedAssets: ContentRelatedAsset[];
  reviewRecords: ContentReviewRecord[];
  versions: ContentVersion[];
}

/**
 * 获取内容聚合详情（任务3）。
 *
 * 后端路由：GET /api/content/:id/detail
 * 一次性返回 8 类关联数据，供详情页聚合展示。
 */
export function getContentAggregatedDetail(id: string): Promise<ApiResponse<ContentAggregatedDetail>> {
  return get<ContentAggregatedDetail>(`/content/${id}/aggregated`);
}

// ============ 任务3：多平台 AI 适配 ============

/** 平台枚举（任务3.2 spec：抖音/小红书/视频号/B站/快手/微博） */
export type AdaptPlatform = 'douyin' | 'xiaohongshu' | 'wechat_channel' | 'bilibili' | 'kuaishou' | 'weibo';

/** 适配风格（任务3.2 spec） */
export type AdaptStyle = 'douyin' | 'xiaohongshu' | 'wechat_channel' | 'general' | 'custom';

/** 适配请求体（任务3.4 spec） */
export interface AdaptContentParams {
  contentId: string;
  style: AdaptStyle;
  /** 创意度 0-100（0=严谨，100=创意） */
  creativity: number;
  platforms: AdaptPlatform[];
}

/** 单个平台的适配结果（任务3.4 spec） */
export interface PlatformAdaptation {
  platform: AdaptPlatform;
  title: string;
  body: string;
  tags: string[];
  /** 尺寸建议（如 "3:4" / "9:16"） */
  size: string;
  /** 封面建议 */
  cover: string;
}

/** 适配响应（任务3.4 spec） */
export interface AdaptContentResponse {
  adaptations: PlatformAdaptation[];
}

/**
 * 任务3.4：调用后端 AI 适配接口
 *
 * POST /api/content/adapt
 * 请求体：{contentId, style, creativity, platforms[]}
 * 响应：{adaptations: [{platform, title, body, tags, size, cover}]}
 *
 * 信息时效：截至 2026-07-19
 */
export function adaptContent(params: AdaptContentParams): Promise<ApiResponse<AdaptContentResponse>> {
  return post<AdaptContentResponse>('/content/adapt', params);
}

// ============ 任务2：批量操作 ============

/**
 * 批量删除请求参数
 * 注：依据项目硬约束，删除走回收站机制（默认30天自动彻底清理）
 */
export interface BatchDeleteContentsParams {
  /** 待删除内容 ID 列表 */
  ids: string[];
  /** 是否跳过回收站直接彻底删除（默认 false，走回收站） */
  permanent?: boolean;
}

/** 批量删除响应 */
export interface BatchDeleteContentsResult {
  /** 实际删除数量 */
  deleted: number;
  /** 失败数量 */
  failed: number;
  /** 失败的 ID 列表 */
  failedIds?: string[];
}

/**
 * 批量删除内容（走回收站）
 *
 * 对接后端 POST /api/content/batch-delete
 * 后端将内容标记为已删除（移入回收站），15/30 天后自动彻底清理
 */
export function batchDeleteContents(params: BatchDeleteContentsParams): Promise<ApiResponse<BatchDeleteContentsResult>> {
  return post<BatchDeleteContentsResult>('/content/batch-delete', params);
}

/** 批量打标签请求参数 */
export interface BatchTagContentsParams {
  /** 待打标签内容 ID 列表 */
  ids: string[];
  /** 要添加的标签列表 */
  tags: string[];
  /** 模式：add 添加 / replace 替换 / remove 移除 */
  mode?: 'add' | 'replace' | 'remove';
}

/** 批量打标签响应 */
export interface BatchTagContentsResult {
  /** 实际成功数量 */
  updated: number;
  /** 失败数量 */
  failed: number;
  /** 失败的 ID 列表 */
  failedIds?: string[];
}

/**
 * 批量为内容打标签
 *
 * 对接后端 POST /api/content/batch-tag（注意：单数 tag，
 * 与 smart-assets 的 batch-tags 是不同端点）
 * 支持新增 / 替换 / 移除三种模式
 */
export function batchTagContents(params: BatchTagContentsParams): Promise<ApiResponse<BatchTagContentsResult>> {
  return post<BatchTagContentsResult>('/content/batch-tag', params);
}

/**
 * 批量导出内容为 CSV
 *
 * 对接后端 GET /api/content/export?ids=...
 * 返回 Blob（CSV 文件流），供前端 download
 *
 * 实现说明：直接使用 axios 实例（绕过 ApiResponse 包装），
 * 因 responseType: 'blob' 时后端返回的是文件流而非 { code, message, data } 结构。
 *
 * 信息时效：截至 2026-07-19
 */
export async function exportContents(ids: string[]): Promise<Blob> {
  const res = await api.get<Blob>('/content/export', {
    params: { ids: ids.join(',') },
    responseType: 'blob',
  });
  return res.data;
}

