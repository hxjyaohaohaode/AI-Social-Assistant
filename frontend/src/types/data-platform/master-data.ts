/**
 * 主数据管理类型定义（V4 P10 Task 56）。
 *
 * 与后端实体保持一致：
 * - backend/src/modules/data-platform/entities/master-data.entity.ts
 *
 * 信息时效：截至 2026-07-17
 */

/** 主数据类型 */
export type MasterDataType =
    | 'customer'
    | 'product'
    | 'supplier'
    | 'employee'
    | 'organization'
    | 'account'
    | 'location'
    | 'material'
    | 'custom';

/** 主数据状态 */
export type MasterDataStatus = 'draft' | 'active' | 'inactive' | 'archived';

/** 版本状态 */
export type VersionStatus = 'draft' | 'published' | 'deprecated';

/** 映射转换类型 */
export type MappingTransformType = 'direct' | 'transform' | 'lookup' | 'constant' | 'composite';

/** 主数据 Schema 字段 */
export interface MasterDataSchemaField {
    name: string;
    type: string;
    description?: string;
    required?: boolean;
    unique?: boolean;
}

/** 主数据 */
export interface MasterDataInfo {
    id: string;
    tenantId: string;
    name: string;
    code: string;
    type: MasterDataType;
    currentVersion: number;
    status: MasterDataStatus;
    description: string | null;
    owner: string | null;
    recordCount: number;
    schema: MasterDataSchemaField[];
    targetSystems: string[];
    metadata: Record<string, unknown>;
    createdAt: string;
    updatedAt: string;
}

/** 主数据版本 */
export interface MasterDataVersionInfo {
    id: string;
    tenantId: string;
    masterDataId: string;
    version: number;
    changeLog: string | null;
    status: VersionStatus;
    data: unknown[];
    schemaSnapshot: MasterDataSchemaField[];
    createdBy: string | null;
    publishedAt: string | null;
    createdAt: string;
    updatedAt: string;
}

/** 主数据映射 */
export interface MasterDataMappingInfo {
    id: string;
    tenantId: string;
    masterDataId: string;
    sourceSystem: string;
    sourceField: string;
    targetField: string;
    transformType: MappingTransformType;
    transformRule: string | null;
    defaultValue: string | null;
    isRequired: boolean;
    isActive: boolean;
    createdAt: string;
    updatedAt: string;
}

/** 同步任务状态 */
export type SyncStatus = 'queued' | 'failed';

/** 同步触发结果 */
export interface SyncTriggerResult {
    masterDataId: string;
    targetSystem: string | null;
    status: SyncStatus;
    syncedAt: string;
}

/** 同步日志 */
export interface SyncLogInfo {
    masterDataId: string;
    syncedAt: string;
    status: string;
}

/** 版本对比结果 */
export interface VersionCompareResult {
    version1: MasterDataVersionInfo;
    version2: MasterDataVersionInfo;
}

/** 创建主数据请求 */
export interface CreateMasterDataRequest {
    name: string;
    code: string;
    type: MasterDataType;
    description?: string;
    owner?: string;
    schema?: MasterDataSchemaField[];
    targetSystems?: string[];
    metadata?: Record<string, unknown>;
}

/** 更新主数据请求 */
export interface UpdateMasterDataRequest {
    name?: string;
    description?: string;
    owner?: string;
    status?: MasterDataStatus;
    schema?: MasterDataSchemaField[];
    targetSystems?: string[];
    metadata?: Record<string, unknown>;
}

/** 查询主数据参数 */
export interface QueryMasterDataParams {
    keyword?: string;
    type?: MasterDataType;
    status?: MasterDataStatus;
    page?: number;
    limit?: number;
}

/** 主数据列表响应 */
export interface MasterDataListResponse {
    items: MasterDataInfo[];
    total: number;
}

/** 创建版本请求 */
export interface CreateVersionRequest {
    changeLog?: string;
    data?: unknown[];
    schemaSnapshot?: MasterDataSchemaField[];
    createdBy?: string;
}

/** 发布版本请求 */
export interface PublishVersionRequest {
    changeLog?: string;
}

/** 创建映射请求 */
export interface CreateMappingRequest {
    masterDataId: string;
    sourceSystem: string;
    sourceField: string;
    targetField: string;
    transformType?: MappingTransformType;
    transformRule?: string;
    defaultValue?: string;
    isRequired?: boolean;
    isActive?: boolean;
}

/** 更新映射请求 */
export interface UpdateMappingRequest {
    transformRule?: string;
    defaultValue?: string;
    isRequired?: boolean;
    isActive?: boolean;
}

/** 触发同步请求 */
export interface TriggerSyncRequest {
    masterDataId: string;
    targetSystem?: string;
}
