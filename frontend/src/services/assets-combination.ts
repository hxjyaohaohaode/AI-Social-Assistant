import { get, post, del } from './api';
import type {
  AssetCombination,
  AssetCombinationListParams,
  CreateAssetCombinationParams,
} from './assets-types';

// ============================================================
// Task 15 SubTask 15.3：素材组合预设
// ============================================================

/**
 * 获取素材组合预设列表
 *
 * 后端 GET /assets/combinations 按当前用户隔离返回组合列表。
 */
export function getAssetCombinations(params: AssetCombinationListParams) {
  return get<{ items: AssetCombination[]; total: number }>('/assets/combinations', { params });
}

/**
 * 创建素材组合预设
 *
 * 后端 POST /assets/combinations 接收 JSON body，创建新的组合预设。
 * 创建时会校验关联资产 ID 是否存在。
 */
export function createAssetCombination(data: CreateAssetCombinationParams) {
  return post<AssetCombination>('/assets/combinations', data);
}

/**
 * 删除素材组合预设
 *
 * 后端 DELETE /assets/combinations/:id 删除指定组合预设。
 */
export function deleteAssetCombination(id: string) {
  return del<void>(`/assets/combinations/${id}`);
}
