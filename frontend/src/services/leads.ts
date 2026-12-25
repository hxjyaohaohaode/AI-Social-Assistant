import { get, post, put } from './api';
import api from './api';
import type { ApiResponse } from '@/types/api';
import type {
  Lead,
  LeadDetail,
  LeadListParams,
  LeadPlatform,
  LeadSourceType,
  LeadCollectFilter,
  LeadCollectInteraction,
  LeadCollectResult,
  LeadMultiDimScore,
  LeadBatchScoreResult,
  LeadAssignResult,
  LeadStatistics,
  LeadStatus,
} from '@/types/leads';

export function getLeads(params: LeadListParams) {
  return get<{ items: Lead[]; total: number }>('/leads', { params });
}

/** 未读线索数（用于侧边栏徽章） */
export function getUnreadLeadsCount() {
  return get<{ count: number }>('/leads/unread-count');
}

export function getLeadDetail(id: string) {
  return get<LeadDetail>(`/leads/${id}`);
}

export function updateLeadStatus(id: string, status: Lead['status']) {
  return put<Lead>(`/leads/${id}/status`, { status });
}

/**
 * AI 多维度评分（BANT 模型：意图/需求/预算/权限/时机）
 * 后端路由：POST /leads/:id/score-enhanced
 */
export function scoreLead(id: string) {
  return post<Lead>(`/leads/${id}/score-enhanced`);
}

/**
 * 批量 AI 评分
 * 后端路由：POST /leads/score/batch
 */
export function batchScoreLeads(params?: { platform?: string; source?: string; limit?: number }) {
  return post<{ total: number; scored: number; results: Lead[] }>('/leads/score/batch', {}, { params });
}

// ============ Task 19.1: 线索自动采集 ============

/**
 * 手动触发线索采集（Task 19.1）。
 * 后端路由：POST /leads/collect
 */
export function collectLeads(
  platform: LeadPlatform | string,
  interactions: LeadCollectInteraction[],
  filter?: LeadCollectFilter,
) {
  return post<LeadCollectResult>('/leads/collect', { platform, interactions, filter });
}

// ============ Task 19.2: AI 多维评分 ============

/**
 * 单条线索 AI 多维评分（Task 19.2）。
 * 后端路由：POST /leads/:id/score
 * 评分维度：意向度 / 匹配度 / 转化概率
 */
export function scoreMultiDim(id: string) {
  return post<LeadMultiDimScore>(`/leads/${id}/score`);
}

/**
 * 批量多维 AI 评分（Task 19.2）。
 * 后端路由：POST /leads/batch-score
 */
export function batchScoreMultiDim(params?: {
  platform?: string;
  sourceType?: LeadSourceType;
  limit?: number;
}) {
  return post<LeadBatchScoreResult>('/leads/batch-score', {}, { params });
}

// ============ Task 19.3: 自动分配与统计 ============

/**
 * 自动分配线索给销售人员（Task 19.3）。
 * 后端路由：POST /leads/:id/auto-assign
 * 若不指定 userId，后端按负载均衡自动选择
 */
export function autoAssignLead(
  id: string,
  options?: { userId?: string; maxLoad?: number; candidateUserIds?: string[] },
) {
  return post<LeadAssignResult>(`/leads/${id}/auto-assign`, options || {});
}

/**
 * 线索多维统计（Task 19.3）。
 * 后端路由：GET /leads/statistics
 */
export function getLeadStatistics(days = 30) {
  return get<LeadStatistics>('/leads/statistics', { params: { days } });
}

// ============ 任务2：批量操作（评分/分配/状态/导出） ============

/**
 * 批量评分请求参数（按选中 IDs 精确评分，区别于 batchScoreMultiDim 的全量分页评分）。
 *
 * 后端路由：POST /leads/batch-score-by-ids
 * Body: { ids: string[] }
 */
export interface BatchScoreByIdsParams {
  ids: string[];
}

/**
 * 批量分配销售人员请求参数。
 *
 * 后端路由：POST /leads/batch-assign
 * Body: { ids: string[], userId?: string }
 * - 指定 userId：将选中线索分配给特定销售人员
 * - 不指定 userId：按负载均衡自动分配
 */
export interface BatchAssignLeadsParams {
  ids: string[];
  /** 指定分配人用户 ID；为空则后端按负载均衡自动分配 */
  userId?: string;
  /** 候选销售人员用户 ID 列表（限制自动分配范围） */
  candidateUserIds?: string[];
}

export interface BatchAssignLeadsResult {
  /** 实际分配数量 */
  assigned: number;
  /** 失败数量 */
  failed: number;
  /** 失败的 ID 列表 */
  failedIds?: string[];
  /** 分配详情：每个线索被分配给的运营人员 */
  details?: Array<{ leadId: string; assignedTo: string; reason: string }>;
}

/**
 * 批量变更线索状态请求参数。
 *
 * 后端路由：POST /leads/batch-status
 * Body: { ids: string[], status: LeadStatus }
 */
export interface BatchUpdateLeadStatusParams {
  ids: string[];
  status: LeadStatus;
}

export interface BatchUpdateLeadStatusResult {
  /** 实际更新数量 */
  updated: number;
  /** 失败数量 */
  failed: number;
  /** 失败的 ID 列表 */
  failedIds?: string[];
}

/**
 * 批量评分（按选中 IDs 精确评分）
 *
 * 与 batchScoreMultiDim 区别：
 *   - batchScoreMultiDim 按 platform/source/limit 范围批量评分（不带 IDs）
 *   - batchScoreByIds 按精确 IDs 列表评分（任务2 选中行触发）
 */
export function batchScoreByIds(params: BatchScoreByIdsParams): Promise<ApiResponse<LeadBatchScoreResult>> {
  return post<LeadBatchScoreResult>('/leads/batch-score-by-ids', params);
}

/**
 * 批量分配销售人员（任务2）
 *
 * 后端路由：POST /leads/batch-assign（lead-engine.controller，owner 口径批量分配）
 */
export function batchAssignLeads(params: BatchAssignLeadsParams): Promise<ApiResponse<BatchAssignLeadsResult>> {
  return post<BatchAssignLeadsResult>('/leads/batch-assign', params);
}

/**
 * 批量变更线索状态（任务2）
 */
export function batchUpdateLeadStatus(params: BatchUpdateLeadStatusParams): Promise<ApiResponse<BatchUpdateLeadStatusResult>> {
  return post<BatchUpdateLeadStatusResult>('/leads/batch-status', params);
}

/**
 * 批量导出线索为 CSV
 *
 * 后端路由：GET /leads/export?ids=...
 * 返回 Blob（CSV 文件流）
 *
 * 实现说明：直接使用 axios 实例（绕过 ApiResponse 包装），
 * 因 responseType: 'blob' 时后端返回的是文件流而非 { code, message, data } 结构。
 */
export async function exportLeads(ids: string[]): Promise<Blob> {
  const res = await api.get<Blob>('/leads/export', {
    params: { ids: ids.join(',') },
    responseType: 'blob',
  });
  return res.data;
}
