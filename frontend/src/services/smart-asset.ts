/**
 * 智能素材库 Service 层
 *
 * 设计意图：
 *   1. 封装后端 18 个接口（前缀 /api/smart-assets）
 *   2. TypeScript 严格类型，所有字段显式标注，禁止 any
 *   3. 与后端 DTO 字段一一对应（参考 backend/src/modules/smart-asset-library/dto/）
 *   4. 复用 ./api 的 get/post/put/patch/del 工具，自动处理鉴权与错误提示
 *
 * 后端路由清单（截至 2026-07-18）：
 *   1. POST   /upload                  上传素材（multipart/form-data）
 *   2. GET    /                        查询素材列表（分页/筛选）
 *   3. GET    /:id                     素材详情
 *   4. PATCH  /:id                     更新素材
 *   5. DELETE /:id                     软删除（放入回收站）
 *   6. POST   /:id/restore             从回收站恢复
 *   7. DELETE /:id/permanent           彻底删除
 *   8. POST   /batch-tags              批量打标签
 *   9. POST   /:id/recognize           触发 AI 识别
 *  10. GET    /:id/tags                查询素材标签
 *  11. POST   /clusters                创建聚类
 *  12. GET    /clusters                查询聚类列表
 *  13. POST   /relations               创建关系
 *  14. GET    /relations               查询关系
 *  15. POST   /semantic-search         语义搜索
 *  16. GET    /recycle-bin             查询回收站
 *  17. DELETE /recycle-bin/:id         彻底删除回收站项
 *  18. POST   /recycle-bin/:id/restore 恢复回收站项
 *
 * 信息时效：截至 2026-07-18，与后端 smart-asset.controller.ts 完全一致
 */
import { get, post, patch, del } from './api';
import api from './api';

// ============================================================
// 类型定义（与后端 entities/ 一一对应）
// ============================================================

/** 素材类型 */
export type SmartAssetType = 'image' | 'video';

/** 素材来源 */
export type SmartAssetSource = 'upload' | 'ai_generated' | 'imported';

/** 标签维度类型（11 维，与后端 AssetTagType 完全一致） */
export type AssetTagType =
    | 'person'
    | 'scene'
    | 'action'
    | 'prop'
    | 'emotion'
    | 'brand'
    | 'time'
    | 'light'
    | 'composition'
    | 'style'
    | 'custom';

/** 聚类类型（3 类） */
export type ClusterType = 'person_ip' | 'scene_group' | 'style_group';

/** 素材关系类型（6 类） */
export type AssetRelationType =
    | 'same_person'
    | 'same_scene'
    | 'variant_of'
    | 'prequel_of'
    | 'sequel_of'
    | 'style_of';

/** 聚类项角色 */
export type ClusterItemRole = 'primary' | 'variant' | 'related';

/** AI 识别模式 */
export type RecognitionMode = 'manual' | 'multi_vision' | 'manual_single' | 'manual_multi';

/** 智能素材主实体（对应 smart_asset 表） */
export interface SmartAsset {
    id: string;
    userId: string;
    type: SmartAssetType;
    /** 相对路径，如 uploads/smart-assets/{userId}/{uuid}.jpg */
    filePath: string;
    /** 缩略图相对路径，视频为 null */
    thumbnailPath: string | null;
    /** OSS Key 预留字段，当前为 null */
    ossKey: string | null;
    /** SHA-256 文件哈希，用于去重 */
    fileHash: string | null;
    /** 元数据（分辨率/时长/拍摄参数等） */
    metadata: Record<string, unknown>;
    /** 状态：active/soft_deleted 等 */
    status: string;
    source: SmartAssetSource;
    createdAt: string;
    updatedAt: string;
    /** 软删除标记，null 表示未删除 */
    deletedAt: string | null;
}

/** 智能素材标签（对应 smart_asset_tag 表） */
export interface SmartAssetTag {
    id: string;
    assetId: string;
    tagType: AssetTagType;
    tagValue: string;
    /** AI 识别置信度（0-1），manual 标签可为 null */
    confidence: number | null;
    /** 标签来源 */
    source: 'manual' | 'ai';
    createdAt: string;
}

/** 智能素材聚类（对应 smart_asset_cluster 表） */
export interface SmartAssetCluster {
    id: string;
    clusterName: string;
    clusterType: ClusterType;
    description: string | null;
    /** 封面素材 ID（指向代表素材） */
    coverAssetId: string | null;
    /** 冗余计数，避免每次聚合查询 cluster_item 表 */
    assetCount: number;
    createdAt: string;
}

/** 聚类项关联（对应 smart_asset_cluster_item 表） */
export interface SmartAssetClusterItem {
    id: string;
    clusterId: string;
    assetId: string;
    role: ClusterItemRole;
    createdAt: string;
}

/** 智能素材关系（对应 smart_asset_relation 表） */
export interface SmartAssetRelation {
    id: string;
    fromAssetId: string;
    toAssetId: string;
    relationType: AssetRelationType;
    /** AI 推断置信度（0-1） */
    confidence: number | null;
    metadata: Record<string, unknown>;
    createdAt: string;
}

/** 回收站项（对应 recycle_bin 表，entityType='smart_asset'） */
export interface RecycleBinItem {
    id: string;
    userId: string;
    entityType: string;
    /** 原素材 ID */
    entityId: string;
    /** 删除前完整数据快照 */
    originalData: Record<string, unknown>;
    deletedAt: string;
    /** 过期时间（默认 30 天后清理） */
    expireAt: string;
    restorable: boolean;
    createdAt: string;
}

/** 语义搜索抽取的实体 */
export interface ExtractedEntity {
    tagType: AssetTagType;
    tagValue: string;
}

/** 语义搜索结果项 */
export interface SemanticSearchResultItem {
    asset: SmartAsset;
    /** 匹配分数（0-1，归一化） */
    score: number;
    /** 匹配理由（可解释） */
    matchReasons: string[];
}

/** 语义搜索结果 */
export interface SemanticSearchResult {
    query: string;
    entities: ExtractedEntity[];
    results: SemanticSearchResultItem[];
    /** 识别耗时（毫秒） */
    duration: number;
}

/** AI 识别结果（对应后端 RecognitionResult） */
export interface RecognitionResult {
    assetId: string;
    mode: RecognitionMode;
    tags: Array<{
        tagType: AssetTagType;
        tagValue: string;
        confidence: number;
    }>;
    /** 是否需要人工补充 */
    needsManualReview: boolean;
    /** 识别耗时（毫秒） */
    duration: number;
    /** 错误信息（若有） */
    error?: string;
}

// ============================================================
// 请求参数类型
// ============================================================

/** 查询素材列表参数（对应 QueryAssetDto） */
export interface SmartAssetListParams {
    type?: SmartAssetType;
    /** 标签值列表（OR 匹配） */
    tags?: string[];
    clusterId?: string;
    page?: number;
    pageSize?: number;
}

/** 上传素材参数（对应 UploadAssetDto，通过 FormData body 传递） */
export interface UploadSmartAssetParams {
    /** multipart 文件 */
    file: File;
    /** 素材类型（必填） */
    type: SmartAssetType;
    /** 来源（默认 upload） */
    source?: SmartAssetSource;
    /** 元数据（JSON 字符串，后端解析） */
    metadata?: Record<string, unknown>;
}

/** 更新素材参数（对应 UpdateAssetDto） */
export interface UpdateSmartAssetParams {
    filePath?: string;
    metadata?: Record<string, unknown>;
}

/** 批量打标签项 */
export interface BatchTagItem {
    tagType: AssetTagType;
    tagValue: string;
    confidence?: number;
    source?: 'manual' | 'ai';
}

/** 批量打标签参数（对应 BatchTagDto） */
export interface BatchTagsParams {
    assetIds: string[];
    tags: BatchTagItem[];
}

/** 创建聚类参数（对应 CreateClusterDto） */
export interface CreateClusterParams {
    clusterName: string;
    clusterType: ClusterType;
    description?: string;
    /** 素材 ID 列表（至少 1 个） */
    assetIds: string[];
}

/** 创建关系参数（对应 CreateRelationDto） */
export interface CreateRelationParams {
    fromAssetId: string;
    toAssetId: string;
    relationType: AssetRelationType;
    confidence?: number;
}

/** 语义搜索参数（对应 SemanticSearchDto） */
export interface SemanticSearchParams {
    /** 自然语言查询语句，如「小虎子跑了起来」 */
    query: string;
    /** 返回数量上限，默认 10 */
    limit?: number;
    /** 素材类型过滤 */
    type?: SmartAssetType;
}

// ============================================================
// 响应类型
// ============================================================

/** 列表查询响应 */
export interface SmartAssetListResult {
    items: SmartAsset[];
    total: number;
    page: number;
    pageSize: number;
}

/** 上传响应 */
export interface UploadSmartAssetResult {
    entity: SmartAsset;
    /** 是否命中去重（哈希已存在） */
    duplicated: boolean;
}

/** 批量打标签响应 */
export interface BatchTagsResult {
    count: number;
    tags: SmartAssetTag[];
}

/** 回收站列表响应 */
export interface RecycleBinListResult {
    items: RecycleBinItem[];
    total: number;
    page: number;
    pageSize: number;
}

/** 创建聚类响应 */
export interface CreateClusterResult {
    cluster: SmartAssetCluster;
    addedCount: number;
}

/** 软删除/恢复/彻底删除响应 */
export interface AssetOperationResult {
    success: boolean;
    /** 回收站记录 ID 或恢复的素材 ID */
    recycleId?: string;
    assetId?: string;
}

// ============================================================
// API 调用函数（18 个接口）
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

/** 15. 语义搜索（核心能力） */
export function semanticSearch(params: SemanticSearchParams): Promise<SemanticSearchResult> {
    return post<SemanticSearchResult>('/smart-assets/semantic-search', params).then((res) => res.data);
}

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

// ============================================================
// 辅助工具函数
// ============================================================

/** 标签维度中文映射（用于 UI 展示） */
export const TAG_TYPE_LABELS: Record<AssetTagType, string> = {
    person: '人物',
    scene: '场景',
    action: '动作',
    prop: '道具',
    emotion: '情绪',
    brand: '品牌',
    time: '时间',
    light: '光线',
    composition: '构图',
    style: '风格',
    custom: '自定义',
};

/** 聚类类型中文映射 */
export const CLUSTER_TYPE_LABELS: Record<ClusterType, string> = {
    person_ip: '人物 IP 矩阵',
    scene_group: '场景分组',
    style_group: '风格分组',
};

/** 关系类型中文映射 */
export const RELATION_TYPE_LABELS: Record<AssetRelationType, string> = {
    same_person: '同一人物',
    same_scene: '同一场景',
    variant_of: '变体',
    prequel_of: '上集',
    sequel_of: '下集',
    style_of: '风格相似',
};

/** 识别模式中文映射 */
export const RECOGNITION_MODE_LABELS: Record<RecognitionMode, string> = {
    manual: '纯人工标注',
    multi_vision: '多视觉模型',
    manual_single: '人工 + 单一模型',
    manual_multi: '人工 + 多模型',
};

/**
 * 构造素材访问 URL
 *
 * 后端返回的 filePath 为相对路径（如 uploads/smart-assets/{userId}/{uuid}.jpg），
 * Umi 配置中 /api 走代理，但素材文件由后端静态目录直接提供，
 * 因此需要在路径前加 /api 前缀以正确代理到后端。
 */
export function buildAssetUrl(filePath: string | null | undefined): string | null {
    if (!filePath) return null;
    // 已是绝对 URL（http/https）直接返回
    if (/^https?:\/\//i.test(filePath)) return filePath;
    // 后端静态资源走 /api 代理
    const normalized = filePath.startsWith('/') ? filePath.slice(1) : filePath;
    return `/api/${normalized}`;
}

// ============================================================
// 任务2：批量操作（批量删除/批量聚类/批量导出）
// ============================================================

/**
 * 批量删除素材请求参数。
 *
 * 后端路由：POST /smart-assets/batch-delete
 * Body: { ids: string[], permanent?: boolean }
 *
 * 默认走回收站（permanent=false），30 天后自动彻底清理；
 * permanent=true 时立即彻底删除（不进回收站，不可恢复）。
 */
export interface BatchDeleteAssetsParams {
    /** 待删除素材 ID 列表 */
    ids: string[];
    /** 是否跳过回收站直接彻底删除（默认 false，走回收站） */
    permanent?: boolean;
}

/** 批量删除响应 */
export interface BatchDeleteAssetsResult {
    /** 实际删除数量 */
    deleted: number;
    /** 失败数量 */
    failed: number;
    /** 失败的 ID 列表 */
    failedIds?: string[];
    /** 回收站记录 ID 列表（permanent=false 时返回） */
    recycleIds?: string[];
}

/**
 * 批量删除素材（走回收站）
 *
 * 与 softDeleteSmartAsset 区别：
 *   - softDeleteSmartAsset 单条删除（DELETE /:id）
 *   - batchDeleteAssets 多条删除（POST /batch-delete，任务2）
 *
 * 后端路由：POST /smart-assets/batch-delete（smart-asset.controller，owner 口径批量软删）
 */
export function batchDeleteAssets(params: BatchDeleteAssetsParams): Promise<BatchDeleteAssetsResult> {
    return post<BatchDeleteAssetsResult>('/smart-assets/batch-delete', params).then((res) => res.data);
}

/**
 * 批量添加到聚类请求参数。
 *
 * 后端路由：POST /smart-assets/clusters/:id/batch-add
 * Body: { assetIds: string[] }
 */
export interface BatchAddToClusterParams {
    clusterId: string;
    assetIds: string[];
}

export interface BatchAddToClusterResult {
    /** 实际添加数量 */
    added: number;
    /** 失败数量 */
    failed: number;
    /** 失败的 ID 列表 */
    failedIds?: string[];
}

/**
 * 批量添加素材到指定聚类（任务2）
 */
export function batchAddToCluster(params: BatchAddToClusterParams): Promise<BatchAddToClusterResult> {
    return post<BatchAddToClusterResult>(`/smart-assets/clusters/${params.clusterId}/batch-add`, { assetIds: params.assetIds }).then((res) => res.data);
}

/**
 * 批量导出素材元数据为 CSV
 *
 * 后端路由：GET /smart-assets/export?ids=...
 * 返回 Blob（CSV 文件流，包含 id/type/source/tags/createdAt 等元数据）
 *
 * 实现说明：直接使用 axios 实例（绕过 ApiResponse 包装），
 * 因 responseType: 'blob' 时后端返回的是文件流而非 { code, message, data } 结构。
 *
 * 信息时效：截至 2026-07-19
 */
export async function exportSmartAssets(ids: string[]): Promise<Blob> {
    const res = await api.get<Blob>('/smart-assets/export', {
        params: { ids: ids.join(',') },
        responseType: 'blob',
    });
    return res.data;
}
