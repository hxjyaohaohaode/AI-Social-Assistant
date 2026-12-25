import { get, post } from './api';
import type {
    SmartAssetCluster,
    SmartAssetRelation,
    ClusterType,
    AssetRelationType,
    CreateClusterParams,
    CreateClusterResult,
    CreateRelationParams,
} from './smart-asset-types';

// ============================================================
// API 调用函数（接口 11-14：聚类与关系）
// ============================================================

/** 11. 创建聚类 */
export function createCluster(params: CreateClusterParams): Promise<CreateClusterResult> {
    return post<CreateClusterResult>('/smart-assets/clusters', params).then((res) => res.data);
}

/** 12. 查询聚类列表 */
export function listClusters(clusterType?: ClusterType): Promise<SmartAssetCluster[]> {
    const config = clusterType ? { params: { clusterType } } : undefined;
    return get<SmartAssetCluster[]>('/smart-assets/clusters', config).then((res) => res.data);
}

/** 13. 创建关系 */
export function createRelation(params: CreateRelationParams): Promise<SmartAssetRelation> {
    return post<SmartAssetRelation>('/smart-assets/relations', params).then((res) => res.data);
}

/** 14. 查询关系列表 */
export function listRelations(
    assetId?: string,
    relationType?: AssetRelationType,
): Promise<SmartAssetRelation[]> {
    const params: Record<string, string> = {};
    if (assetId) params.assetId = assetId;
    if (relationType) params.relationType = relationType;
    return get<SmartAssetRelation[]>('/smart-assets/relations', { params }).then((res) => res.data);
}
