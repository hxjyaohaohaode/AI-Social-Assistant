import { get, post, del } from './api';
import type {
    RecycleBinListResult,
    AssetOperationResult,
} from './smart-asset-types';

// ============================================================
// API 调用函数（接口 16-18：回收站）
// ============================================================

/** 16. 查询回收站列表 */
export function listRecycleBin(page = 1, pageSize = 20): Promise<RecycleBinListResult> {
    return get<RecycleBinListResult>('/smart-assets/recycle-bin', {
        params: { page, pageSize },
    }).then((res) => res.data);
}

/** 17. 彻底删除回收站项（按回收站记录 ID） */
export function permanentDeleteRecycleItem(id: string): Promise<AssetOperationResult> {
    return del<AssetOperationResult>(`/smart-assets/recycle-bin/${id}`).then((res) => res.data);
}

/** 18. 恢复回收站项（按回收站记录 ID） */
export function restoreRecycleItem(id: string): Promise<AssetOperationResult> {
    return post<AssetOperationResult>(`/smart-assets/recycle-bin/${id}/restore`).then((res) => res.data);
}
