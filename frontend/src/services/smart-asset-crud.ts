import { get, post, patch, del } from './api';
import type {
    SmartAsset,
    SmartAssetTag,
    SmartAssetListParams,
    SmartAssetListResult,
    UploadSmartAssetParams,
    UploadSmartAssetResult,
    UpdateSmartAssetParams,
    BatchTagsParams,
    BatchTagsResult,
    RecognitionResult,
    SemanticSearchParams,
    SemanticSearchResult,
    AssetOperationResult,
} from './smart-asset-types';

// ============================================================
// API 调用函数（接口 1-10、15）
// ============================================================

/** 1. 上传素材（multipart/form-data） */
export function uploadSmartAsset(params: UploadSmartAssetParams): Promise<UploadSmartAssetResult> {
    const formData = new FormData();
    formData.append('file', params.file);
    formData.append('type', params.type);
    if (params.source) {
        formData.append('source', params.source);
    }
    if (params.metadata) {
        formData.append('metadata', JSON.stringify(params.metadata));
    }
    return post<UploadSmartAssetResult>('/smart-assets/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
    }).then((res) => res.data);
}

/** 2. 查询素材列表（分页/筛选） */
export function listSmartAssets(params: SmartAssetListParams): Promise<SmartAssetListResult> {
    return get<SmartAssetListResult>('/smart-assets', { params }).then((res) => res.data);
}

/** 3. 查询素材详情 */
export function getSmartAsset(id: string): Promise<SmartAsset> {
    return get<SmartAsset>(`/smart-assets/${id}`).then((res) => res.data);
}

/** 4. 更新素材（仅允许更新 filePath 与 metadata） */
export function updateSmartAsset(id: string, params: UpdateSmartAssetParams): Promise<SmartAsset> {
    return patch<SmartAsset>(`/smart-assets/${id}`, params).then((res) => res.data);
}

/** 5. 软删除素材（放入回收站） */
export function softDeleteSmartAsset(id: string): Promise<AssetOperationResult> {
    return del<AssetOperationResult>(`/smart-assets/${id}`).then((res) => res.data);
}

/** 6. 从回收站恢复素材（按素材 ID） */
export function restoreSmartAsset(id: string): Promise<AssetOperationResult> {
    return post<AssetOperationResult>(`/smart-assets/${id}/restore`).then((res) => res.data);
}

/** 7. 彻底删除素材（按素材 ID） */
export function permanentDeleteSmartAsset(id: string): Promise<AssetOperationResult> {
    return del<AssetOperationResult>(`/smart-assets/${id}/permanent`).then((res) => res.data);
}

/** 8. 批量打标签 */
export function batchTags(params: BatchTagsParams): Promise<BatchTagsResult> {
    return post<BatchTagsResult>('/smart-assets/batch-tags', params).then((res) => res.data);
}

/** 9. 触发 AI 识别 */
export function recognizeSmartAsset(id: string): Promise<RecognitionResult> {
    return post<RecognitionResult>(`/smart-assets/${id}/recognize`).then((res) => res.data);
}

/** 10. 查询素材标签 */
export function getSmartAssetTags(id: string): Promise<SmartAssetTag[]> {
    return get<SmartAssetTag[]>(`/smart-assets/${id}/tags`).then((res) => res.data);
}

/** 15. 语义搜索（核心能力） */
export function semanticSearch(params: SemanticSearchParams): Promise<SemanticSearchResult> {
    return post<SemanticSearchResult>('/smart-assets/semantic-search', params).then((res) => res.data);
}
