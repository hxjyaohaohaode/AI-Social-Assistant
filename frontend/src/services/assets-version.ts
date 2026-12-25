import { get, post, put } from './api';
import type { Asset, UploadAssetOptions } from './assets-types';

// ============================================================
// Task 15 SubTask 15.2：标签管理 + 版本管理
// ============================================================

/**
 * 更新资产标签（覆盖式）
 *
 * 后端 PUT /assets/:id/tags 接收 { tags: string[] } JSON body。
 * 设计意图：覆盖式更新，避免客户端与服务端标签状态不一致。
 */
export function updateAssetTags(id: string, tags: string[]) {
  return put<Asset>(`/assets/${id}/tags`, { tags });
}

/**
 * 上传新版本（保留旧版本）
 *
 * 后端 POST /assets/:id/versions 通过 Query 参数接收 tags、category 等元数据，
 * FormData 携带文件。新版本成为当前版本，旧版本 isCurrent 置为 false。
 */
export function uploadAssetVersion(parentId: string, formData: FormData, options?: UploadAssetOptions) {
  const query: string[] = [];
  if (options?.tags?.length) {
    query.push(`tags=${encodeURIComponent(options.tags.join(','))}`);
  }
  if (options?.category) {
    query.push(`category=${encodeURIComponent(options.category)}`);
  }
  if (options?.source) {
    query.push(`source=${encodeURIComponent(options.source)}`);
  }
  if (options?.sourceTaskId) {
    query.push(`sourceTaskId=${encodeURIComponent(options.sourceTaskId)}`);
  }
  if (options?.width !== undefined) {
    query.push(`width=${encodeURIComponent(options.width)}`);
  }
  if (options?.height !== undefined) {
    query.push(`height=${encodeURIComponent(options.height)}`);
  }
  if (options?.duration !== undefined) {
    query.push(`duration=${encodeURIComponent(options.duration)}`);
  }
  if (options?.autoTag) {
    query.push(`autoTag=true`);
  }
  if (options?.prompt) {
    query.push(`prompt=${encodeURIComponent(options.prompt)}`);
  }
  const url = query.length > 0 ? `/assets/${parentId}/versions?${query.join('&')}` : `/assets/${parentId}/versions`;
  return post<Asset>(url, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
}

/**
 * 获取版本历史
 *
 * 后端 GET /assets/:id/versions 返回该资产的所有版本（按 version 倒序）。
 * 支持传入任意版本 ID：后端会解析为根版本后查询整条版本链。
 */
export function getAssetVersions(id: string) {
  return get<Asset[]>(`/assets/${id}/versions`);
}

/**
 * 回滚到指定版本
 *
 * 后端 POST /assets/:id/rollback/:versionId 将目标版本设为当前版本，
 * 同版本链中其他所有版本的 isCurrent 置为 false。不删除任何版本。
 */
export function rollbackAssetVersion(assetId: string, targetVersionId: string) {
  return post<Asset>(`/assets/${assetId}/rollback/${targetVersionId}`);
}
