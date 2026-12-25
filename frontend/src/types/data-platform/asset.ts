/**
 * 数据资产管理类型定义（V4 P10 Task 53）。
 *
 * 与后端实体保持一致：
 * - backend/src/modules/data-platform/entities/data-asset.entity.ts
 *
 * 信息时效：截至 2026-07-17
 */

/** 资产类型 */
export type AssetType =
    | 'table'
    | 'view'
    | 'api'
    | 'file'
    | 'stream'
    | 'model'
    | 'dashboard';

/** 资产状态 */
export type AssetStatus = 'draft' | 'published' | 'deprecated' | 'archived';

/** 资产访问类型 */
export type AssetAccessType = 'view' | 'query' | 'export' | 'modify' | 'admin';

/** 资产访问结果 */
export type AssetAccessResult = 'success' | 'denied' | 'error';

/** 资产 Schema 字段 */
export interface AssetSchemaField {
    name: string;
    type: string;
    description?: string;
    required?: boolean;
}

/** 数据资产 */
export interface DataAssetInfo {
    id: string;
    tenantId: string;
    name: string;
    code: string;
    type: AssetType;
    categoryId: string | null;
    tags: string[];
    owner: string | null;
    description: string | null;
    schema: AssetSchemaField[];
    qualityScore: number;
    sourceSystem: string | null;
    status: AssetStatus;
    accessCount: number;
    businessTerms: string[];
    metadata: Record<string, unknown>;
    createdAt: string;
    updatedAt: string;
}

/** 资产分类 */
export interface AssetCategoryInfo {
    id: string;
    tenantId: string;
    name: string;
    code: string;
    parentId: string | null;
    description: string | null;
    sortOrder: number;
    icon: string | null;
    createdAt: string;
    updatedAt: string;
}

/** 资产标签 */
export interface AssetTagInfo {
    id: string;
    tenantId: string;
    name: string;
    color: string;
    description: string | null;
    assetCount: number;
    createdAt: string;
    updatedAt: string;
}

/** 资产访问记录 */
export interface AssetAccessInfo {
    id: string;
    tenantId: string;
    assetId: string;
    userId: string;
    userName: string | null;
    accessType: AssetAccessType;
    result: AssetAccessResult;
    ip: string | null;
    userAgent: string | null;
    details: Record<string, unknown>;
    accessedAt: string;
}

/** 资产详情（含访问记录） */
export interface AssetDetailInfo {
    asset: DataAssetInfo;
    accesses: AssetAccessInfo[];
}

/** 创建资产请求 */
export interface CreateAssetRequest {
    name: string;
    code: string;
    type: AssetType;
    categoryId?: string;
    tags?: string[];
    owner?: string;
    description?: string;
    schema?: AssetSchemaField[];
    sourceSystem?: string;
    businessTerms?: string[];
    metadata?: Record<string, unknown>;
}

/** 更新资产请求 */
export interface UpdateAssetRequest {
    name?: string;
    categoryId?: string;
    tags?: string[];
    owner?: string;
    description?: string;
    schema?: AssetSchemaField[];
    sourceSystem?: string;
    type?: AssetType;
    status?: AssetStatus;
    businessTerms?: string[];
    metadata?: Record<string, unknown>;
}

/** 查询资产参数 */
export interface QueryAssetsParams {
    keyword?: string;
    type?: AssetType;
    categoryId?: string;
    status?: AssetStatus;
    owner?: string;
    tagId?: string;
    page?: number;
    limit?: number;
}

/** 资产列表响应 */
export interface AssetListResponse {
    items: DataAssetInfo[];
    total: number;
}

/** 创建分类请求 */
export interface CreateCategoryRequest {
    name: string;
    code: string;
    parentId?: string;
    description?: string;
    sortOrder?: number;
    icon?: string;
}

/** 创建标签请求 */
export interface CreateTagRequest {
    name: string;
    color?: string;
    description?: string;
}

/** 记录访问请求 */
export interface RecordAccessRequest {
    assetId: string;
    accessType: AssetAccessType;
    result?: AssetAccessResult;
    ip?: string;
    userAgent?: string;
    details?: Record<string, unknown>;
}

/** 更新资产评分请求 */
export interface UpdateAssetScoreRequest {
    qualityScore: number;
}
