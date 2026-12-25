/**
 * 智能素材库类型定义
 *
 * 设计意图：抽离原 smart-asset.ts 的所有类型定义（实体/请求参数/响应类型），
 * 由 smart-asset.ts 通过 `export *` re-export，保证调用方零变更。
 * 子模块通过 `import type { ... } from './smart-asset-types'` 引用类型。
 *
 * 信息时效：截至 2026-07-18，与后端 smart-asset.controller.ts 完全一致
 */

// ============================================================
// 实体类型定义（与后端 entities/ 一一对应）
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
