/**
 * 数据血缘追踪类型定义（V4 P10 Task 54）。
 *
 * 与后端实体保持一致：
 * - backend/src/modules/data-platform/entities/data-lineage.entity.ts
 *
 * 信息时效：截至 2026-07-17
 */

/** 血缘采集方式 */
export type LineageSource = 'manual' | 'auto' | 'inferred';

/** 血缘节点类型 */
export type LineageNodeType = 'source' | 'transform' | 'sink' | 'branch';

/** 血缘边类型 */
export type LineageEdgeType = 'direct' | 'conditional' | 'broadcast' | 'aggregate';

/** 血缘分析方向 */
export type LineageDirection = 'upstream' | 'downstream' | 'both';

/** 数据血缘 */
export interface DataLineageInfo {
    id: string;
    tenantId: string;
    assetId: string;
    name: string | null;
    source: LineageSource;
    transformation: string | null;
    upstreamAssetIds: string[];
    downstreamAssetIds: string[];
    metadata: Record<string, unknown>;
    createdAt: string;
    updatedAt: string;
}

/** 血缘节点 */
export interface LineageNodeInfo {
    id: string;
    tenantId: string;
    lineageId: string;
    assetId: string | null;
    label: string;
    nodeType: LineageNodeType;
    position: { x: number; y: number };
    metadata: Record<string, unknown>;
    createdAt: string;
    updatedAt: string;
}

/** 血缘边 */
export interface LineageEdgeInfo {
    id: string;
    tenantId: string;
    lineageId: string;
    sourceNodeId: string;
    targetNodeId: string;
    edgeType: LineageEdgeType;
    transformation: string | null;
    metadata: Record<string, unknown>;
    createdAt: string;
    updatedAt: string;
}

/** 血缘详情（含节点与边） */
export interface LineageDetailInfo {
    lineage: DataLineageInfo;
    nodes: LineageNodeInfo[];
    edges: LineageEdgeInfo[];
}

/** 血缘节点 DTO */
export interface LineageNodeInput {
    assetId?: string;
    label: string;
    nodeType: LineageNodeType;
    position?: { x: number; y: number };
    metadata?: Record<string, unknown>;
}

/** 血缘边 DTO */
export interface LineageEdgeInput {
    sourceNodeId: string;
    targetNodeId: string;
    edgeType?: LineageEdgeType;
    transformation?: string;
    metadata?: Record<string, unknown>;
}

/** 创建血缘请求 */
export interface CreateLineageRequest {
    assetId: string;
    name?: string;
    source?: LineageSource;
    transformation?: string;
    upstreamAssetIds?: string[];
    downstreamAssetIds?: string[];
    nodes?: LineageNodeInput[];
    edges?: LineageEdgeInput[];
    metadata?: Record<string, unknown>;
}

/** 查询血缘参数 */
export interface QueryLineageParams {
    assetId?: string;
    keyword?: string;
    source?: LineageSource;
}

/** 影响分析请求 */
export interface ImpactAnalysisRequest {
    assetId: string;
    direction?: LineageDirection;
    maxDepth?: number;
}

/** 根因分析请求 */
export interface RootCauseAnalysisRequest {
    assetId: string;
    maxDepth?: number;
}

/** 影响分析响应 */
export interface ImpactAnalysisResponse {
    rootAssetId: string;
    direction: LineageDirection;
    impactedAssets: Array<{
        assetId: string;
        depth: number;
        paths: string[][];
    }>;
}

/** 根因分析响应 */
export interface RootCauseAnalysisResponse {
    anomalyAssetId: string;
    rootCauses: Array<{
        assetId: string;
        depth: number;
        path: string[];
    }>;
}
