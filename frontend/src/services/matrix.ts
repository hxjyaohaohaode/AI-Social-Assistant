import { get, post, put, del } from './api';
import api from './api';
import type { ApiResponse } from '@/types/api';
import type {
  PlatformAccount,
  AccountGroup,
  AccountListParams,
  AccountOperationLog,
  OAuthAuthorizeParams,
  OAuthAuthorizeResult,
  CreateAccountPayload,
  BindCookiePayload,
  BindOAuthPayload,
  BindResult,
  AccountHealthResult,
  AccountHealthSummary,
  ContentProfile,
  TargetAudience,
  AccountRecommendationResult,
  AccountStatus,
} from '@/types/account';

export function getAccounts(params?: AccountListParams) {
  return get<{ items: PlatformAccount[]; total: number }>('/matrix/accounts', { params });
}

export function getAccount(id: string) {
  return get<PlatformAccount>(`/matrix/accounts/${id}`);
}

/**
 * P1 安全修复：创建账号使用独立的 CreateAccountPayload 类型。
 * 用户可上传原始凭证（cookieData/accessToken），后端加密存储；
 * 返回的 PlatformAccount 已脱敏（只有 hasXxx 标志位）。
 */
export function createAccount(data: CreateAccountPayload) {
  return post<PlatformAccount>('/matrix/accounts', data);
}

export function updateAccount(id: string, data: Partial<CreateAccountPayload>) {
  return put<PlatformAccount>(`/matrix/accounts/${id}`, data);
}

export function deleteAccount(id: string) {
  return del<void>(`/matrix/accounts/${id}`);
}

export function getGroups(page = 1, pageSize = 50) {
  // 参数对齐：后端接收 @Query('pageSize')，前端原传 limit 被忽略
  return get<{ items: AccountGroup[]; total: number }>('/matrix/groups', { params: { page, pageSize } });
}

export function getGroup(id: string) {
  return get<AccountGroup>(`/matrix/groups/${id}`);
}

export function createGroup(data: Partial<AccountGroup>) {
  return post<AccountGroup>('/matrix/groups', data);
}

export function updateGroup(id: string, data: Partial<AccountGroup>) {
  return put<AccountGroup>(`/matrix/groups/${id}`, data);
}

export function deleteGroup(id: string) {
  return del<void>(`/matrix/groups/${id}`);
}

/**
 * 修复2：批量分配账号到指定分组。
 * 后端 POST /matrix/groups/:id/accounts，body: { accountIds: string[] }。
 */
export function assignAccountsToGroup(groupId: string, accountIds: string[]) {
  return post<{ assigned: number; groupId: string }>(`/matrix/groups/${groupId}/accounts`, { accountIds });
}

export function authorizeOAuth(data: OAuthAuthorizeParams) {
  return post<OAuthAuthorizeResult>('/matrix/accounts/oauth/authorize', data);
}

export function refreshOAuthToken(accountId: string) {
  // 字段对齐：后端返回 { accountId, platform, message }，非完整 PlatformAccount
  return post<{ accountId: string; platform: string; message: string }>(`/matrix/accounts/${accountId}/oauth/refresh`);
}

export function checkAccountHealth(accountId: string) {
  // 字段对齐：后端返回完整健康检查结果，前端原类型仅含子集
  return post<{
    accountId: string;
    platform: string;
    status: string;
    healthScore: number;
    isTokenExpired: boolean;
    checkedAt: string;
  }>(`/matrix/accounts/${accountId}/health-check`);
}

export function checkCookieStatus(accountId: string) {
  return get<{ valid: boolean; message: string }>(`/matrix/accounts/${accountId}/cookie-status`);
}

export function updateAccountCookie(accountId: string, cookieData: string) {
  return put<{ message: string; accountId: string }>(`/matrix/accounts/${accountId}/cookie`, { cookieData });
}

export function syncAccount(id: string) {
  return post<PlatformAccount>(`/matrix/accounts/${id}/sync`);
}

export function syncAllAccounts() {
  // 修复7：后端 syncAllAccounts 返回 { synced, failed, details }，前端原类型缺少 details 字段
  return post<{ synced: number; failed: number; details: Array<Record<string, unknown>> }>('/matrix/accounts/sync-all');
}

export function getOperationLogs(params?: { accountId?: string; page?: number; pageSize?: number }) {
  // 字段对齐：后端返回 { items, total }，前端原声明为数组
  return get<{ items: AccountOperationLog[]; total: number }>('/matrix/operation-logs', { params });
}

/** 账号监控状态（用于侧边栏徽章，返回异常账号数） */
export interface AccountMonitorStatus {
  /** 异常账号数 */
  abnormalCount: number;
}

/** 获取账号监控状态（用于侧边栏徽章） */
export function getAccountStatus() {
  return get<AccountMonitorStatus>('/matrix/accounts/status');
}

// ============ Task 18.1: 账号绑定（Cookie / OAuth） ============

/**
 * 绑定账号 Cookie（Task 18.1）。
 * 后端路由：POST /matrix/accounts/:id/bind-cookie
 */
export function bindCookie(accountId: string, data: BindCookiePayload) {
  return post<BindResult>(`/matrix/accounts/${accountId}/bind-cookie`, data);
}

/**
 * 通过 OAuth code 绑定账号（Task 18.1）。
 * 后端路由：POST /matrix/accounts/:id/bind-oauth
 */
export function bindOAuth(accountId: string, data: BindOAuthPayload) {
  return post<BindResult>(`/matrix/accounts/${accountId}/bind-oauth`, data);
}

/**
 * 解绑账号凭证（Task 18.1）。
 * 后端路由：POST /matrix/accounts/:id/unbind
 */
export function unbindAccount(accountId: string) {
  return post<{ message: string; accountId: string }>(`/matrix/accounts/${accountId}/unbind`);
}

// ============ Task 18.2: 账号健康监控 ============

/**
 * 获取所有账号健康概览（Task 18.2）。
 * 后端路由：GET /matrix/accounts/health-summary
 */
export function getHealthSummary() {
  return get<AccountHealthSummary>('/matrix/accounts/health-summary');
}

/**
 * 检测单账号健康状态（Task 18.2）。
 * 后端路由：GET /matrix/accounts/:id/health
 */
export function getAccountHealthById(accountId: string) {
  return get<AccountHealthResult>(`/matrix/accounts/${accountId}/health`);
}

// ============ Task 18.3: AI 智能账号推荐 ============

/**
 * AI 智能账号推荐（Task 18.3）。
 * 后端路由：POST /matrix/accounts/recommend
 */
export function recommendAccounts(contentProfile: ContentProfile, targetAudience?: TargetAudience) {
  return post<AccountRecommendationResult>('/matrix/accounts/recommend', { contentProfile, targetAudience });
}

// ============ 任务2：批量操作（分组/启停/刷新 token/导出） ============

/**
 * 批量设置账号状态请求参数（任务2 启停）。
 *
 * 后端路由：POST /matrix/accounts/batch-status
 * Body: { ids: string[], status: AccountStatus }
 *
 * 用途：
 *   - active：批量启用账号
 *   - disabled：批量停用账号
 *   - 其他状态（expired/banned/warning）一般由后端监控自动标记，前端不主动设置
 */
export interface BatchSetAccountStatusParams {
  ids: string[];
  status: AccountStatus;
}

export interface BatchSetAccountStatusResult {
  /** 实际更新数量 */
  updated: number;
  /** 失败数量 */
  failed: number;
  /** 失败的 ID 列表 */
  failedIds?: string[];
}

/**
 * 批量刷新账号 OAuth token 请求参数（任务2）。
 *
 * 后端路由：POST /matrix/accounts/batch-refresh-token
 * Body: { ids: string[] }
 */
export interface BatchRefreshTokenParams {
  ids: string[];
}

export interface BatchRefreshTokenResult {
  /** 实际刷新成功数量 */
  refreshed: number;
  /** 失败数量 */
  failed: number;
  /** 失败详情（accountId + 失败原因） */
  details?: Array<{ accountId: string; reason: string }>;
}

/**
 * 批量设置账号状态（任务2 启停）。
 */
export function batchSetAccountStatus(params: BatchSetAccountStatusParams): Promise<ApiResponse<BatchSetAccountStatusResult>> {
  return post<BatchSetAccountStatusResult>('/matrix/accounts/batch-status', params);
}

/**
 * 批量刷新账号 OAuth token（任务2）。
 */
export function batchRefreshToken(params: BatchRefreshTokenParams): Promise<ApiResponse<BatchRefreshTokenResult>> {
  return post<BatchRefreshTokenResult>('/matrix/accounts/batch-refresh-token', params);
}

/**
 * 批量导出账号元数据为 CSV
 *
 * 后端路由：GET /matrix/accounts/export?ids=...
 * 返回 Blob（CSV 文件流，包含 id/platform/displayName/accountStatus/healthScore 等元数据）
 *
 * 实现说明：直接使用 axios 实例（绕过 ApiResponse 包装），
 * 因 responseType: 'blob' 时后端返回的是文件流而非 { code, message, data } 结构。
 *
 * 信息时效：截至 2026-07-19
 */
export async function exportAccounts(ids: string[]): Promise<Blob> {
  const res = await api.get<Blob>('/matrix/accounts/export', {
    params: { ids: ids.join(',') },
    responseType: 'blob',
  });
  return res.data;
}

// ============ Task 3.4: 账号矩阵兜底事件 ============

/** 兜底矩阵事件条目（后端 fallback_events 表只读视图） */
export interface FallbackEventItem {
  id: string;
  layer: string;
  channel: string;
  fallbackChannel: string | null;
  reason: string;
  status: 'triggered' | 'recovered' | 'failed';
  resourceId: string | null;
  createdAt: string;
}

/**
 * 账号矩阵兜底事件（最近降级/改派/冷却/挂起）。
 * 后端路由：GET /matrix-monitor/fallback-events
 */
export function getFallbackEvents(params?: { layer?: string; limit?: number }) {
  return get<{ items: FallbackEventItem[]; total: number }>('/matrix-monitor/fallback-events', { params });
}