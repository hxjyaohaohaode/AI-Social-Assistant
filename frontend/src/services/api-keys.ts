import { get, post, put, del } from './api';
import type { ApiResponse } from '@/types/api';

export interface ApiKey {
  id: string;
  provider: string;
  keyName: string;
  /**
   * 注意：后端 ApiKeysController 启用 ClassSerializerInterceptor，
   * 实体上的 encryptedKey 带 @Exclude()，响应中永不返回密文——
   * 前端类型不得声明该字段（对齐后端实际返回）。
   */
  isActive: boolean;
  dailyLimit?: number;
  usedToday?: number;
  lastResetAt?: string;
  createdAt: string;
}

export interface CreateApiKeyParams {
  provider: string;
  keyName: string;
  apiKey: string;
  apiSecret?: string;
  dailyLimit?: number;
}

export interface UpdateApiKeyParams {
  keyName?: string;
  apiKey?: string;
  apiSecret?: string;
  dailyLimit?: number;
  isActive?: boolean;
}

export interface TestApiKeyResult {
  success: boolean;
  message: string;
  latency?: number;
}

export interface ProviderInfo {
  key: string;
  name: string;
  description: string;
  docsUrl: string;
  registerUrl: string;
  statusUrl: string;
  pricingUrl: string;
  guideSteps: string[];
  keyFields: string[];
  models: string[];
  icon: string;
}

export function getApiKeys(page = 1, limit = 50) {
  return get<{ items: ApiKey[]; total: number }>('/api-keys', { params: { page, limit } });
}

export function createApiKey(data: CreateApiKeyParams) {
  return post<ApiKey>('/api-keys', data);
}

export function updateApiKey(id: string, data: UpdateApiKeyParams) {
  return put<ApiKey>(`/api-keys/${id}`, data);
}

export function deleteApiKey(id: string) {
  return del<void>(`/api-keys/${id}`);
}

export function testApiKey(id: string) {
  return post<TestApiKeyResult>(`/api-keys/${id}/test`);
}

export function getProviders() {
  return get<ProviderInfo[]>('/api-keys/providers');
}

/**
 * 批量导入 API Key（Task 2.2 / H-05：统一复用 /api-keys 真实控制器）
 *
 * 输入格式（每行一条）：key / key:secret / key,label；# 注释与空行跳过
 * 后端逐条加密落库（createdBy=当前用户），单条失败不中断整体
 */
export function batchImportApiKeys(data: { provider: string; content: string }): Promise<ApiResponse<{ imported: number; failed: number; details?: Array<{ line: number; reason: string }> }>> {
  return post('/api-keys/batch-import', data);
}
