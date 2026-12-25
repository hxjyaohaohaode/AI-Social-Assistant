import { get, post, put, del } from './api';
import type { FixedAsset, FixedAssetListParams, UploadFixedAssetOptions } from './assets-types';

// ============================================================
// Task 33 SubTask 33.6：固定素材管理（预置人物/场景/道具）
// ============================================================

/**
 * 上传固定素材
 *
 * 后端 POST /fixed-assets/upload 通过 Query 参数接收 name、category、adaptation 等元数据，
 * FormData 携带文件。
 */
export function uploadFixedAsset(formData: FormData, options: UploadFixedAssetOptions) {
  const query: string[] = [];
  query.push(`name=${encodeURIComponent(options.name)}`);
  query.push(`category=${encodeURIComponent(options.category)}`);
  if (options.adaptation) {
    query.push(`adaptation=${encodeURIComponent(options.adaptation)}`);
  }
  if (options.tags?.length) {
    query.push(`tags=${encodeURIComponent(options.tags.join(','))}`);
  }
  if (options.description) {
    query.push(`description=${encodeURIComponent(options.description)}`);
  }
  if (options.width !== undefined) {
    query.push(`width=${encodeURIComponent(options.width)}`);
  }
  if (options.height !== undefined) {
    query.push(`height=${encodeURIComponent(options.height)}`);
  }
  if (options.duration !== undefined) {
    query.push(`duration=${encodeURIComponent(options.duration)}`);
  }
  if (options.sortOrder !== undefined) {
    query.push(`sortOrder=${encodeURIComponent(options.sortOrder)}`);
  }
  const url = `/fixed-assets/upload?${query.join('&')}`;
  return post<FixedAsset>(url, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
}

/** 查询固定素材列表 */
export function getFixedAssets(params: FixedAssetListParams) {
  return get<{ items: FixedAsset[]; total: number }>('/fixed-assets', { params });
}

/** 获取单个固定素材 */
export function getFixedAssetById(id: string) {
  return get<FixedAsset>(`/fixed-assets/${id}`);
}

/** 获取版本历史 */
export function getFixedAssetVersions(id: string) {
  return get<FixedAsset[]>(`/fixed-assets/${id}/versions`);
}

/** 替换素材（创建新版本） */
export function replaceFixedAsset(id: string, formData: FormData) {
  return post<FixedAsset>(`/fixed-assets/${id}/replace`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
}

/** 回滚到指定版本 */
export function rollbackFixedAsset(assetId: string, targetVersionId: string) {
  return post<FixedAsset>(`/fixed-assets/${assetId}/rollback/${targetVersionId}`);
}

/** 更新素材元数据 */
export function updateFixedAssetMeta(
  id: string,
  updates: { name?: string; adaptation?: string; description?: string; tags?: string[]; isActive?: boolean; sortOrder?: number },
) {
  return put<FixedAsset>(`/fixed-assets/${id}`, updates);
}

/** 删除固定素材（含所有版本） */
export function deleteFixedAsset(id: string) {
  return del<void>(`/fixed-assets/${id}`);
}
