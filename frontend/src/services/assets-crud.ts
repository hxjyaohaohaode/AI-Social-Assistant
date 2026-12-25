import { get, post, del } from './api';
import type { Asset, AssetListParams, UploadAssetOptions, CreateTextAssetParams } from './assets-types';

/**
 * 上传资产文件
 *
 * 后端 POST /assets/upload 通过 Query 参数接收 tags、category、source 等元数据，
 * 而非 FormData 字段。此处将可选参数拼接为 query string 传递。
 *
 * 设计意图：AI 生成素材入库时，统一通过此接口将生成参数（prompt/模型/尺寸等）
 * 作为元数据写入资产记录，便于后续检索、分组与追溯。
 */
export function uploadAsset(formData: FormData, options?: UploadAssetOptions) {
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
  const url = query.length > 0 ? `/assets/upload?${query.join('&')}` : '/assets/upload';
  return post<Asset>(url, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
}

/**
 * 创建文本素材（如 AI 生成的文案）
 *
 * 后端 POST /assets 接口接收 JSON body，将文本内容以 .txt 文件形式上传至 MinIO，
 * 创建 fileType='document' 的资产记录。与 POST /assets/upload（multipart 文件上传）互补。
 */
export function createTextAsset(data: CreateTextAssetParams) {
  return post<Asset>('/assets', data);
}

export function getAssets(params: AssetListParams) {
  return get<{ items: Asset[]; total: number }>('/assets', { params });
}

export function searchAssets(params: { keyword: string; type?: string; page?: number; pageSize?: number }) {
  return get<{ items: Asset[]; total: number }>('/assets/search', { params });
}

export function deleteAsset(id: string) {
  return del<void>(`/assets/${id}`);
}
