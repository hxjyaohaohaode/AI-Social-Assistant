/**
 * 直播脚本模块前端类型定义（Task 11）。
 *
 * 与后端实体保持一致：
 * - backend/src/modules/live-script/entities/live-session.entity.ts
 * - backend/src/modules/live-script/entities/script-segment.entity.ts
 * - backend/src/modules/live-script/entities/script-template.entity.ts
 * - backend/src/modules/live-script/dto/live-script.dto.ts
 *
 * 设计意图：前端类型与后端字段名一一对应（camelCase），
 * 由后端 TypeORM 序列化后通过 JSON 返回，前端直接消费。
 *
 * 信息截止时间：2026-07-17
 */

/** 直播会话状态 */
export type LiveSessionStatus = 'draft' | 'scheduled' | 'live' | 'ended' | 'cancelled';

/** 直播平台 */
export type LivePlatform = 'douyin' | 'kuaishou' | 'video_account' | 'other';

/** 脚本片段类型 — 对应 SubTask 11.2-11.6 的话术分类 */
export type ScriptSegmentType =
    | 'opening' // 开场白
    | 'product_intro' // 产品介绍
    | 'interaction' // 互动话术
    | 'closing' // 促单话术
    | 'emergency' // 应急话术
    | 'transition' // 过渡话术
    | 'warmup'; // 暖场话术

/** 直播会话（LiveSessionEntity） */
export interface LiveSession {
    id: string;
    tenantId: string;
    title: string;
    platform: LivePlatform;
    anchorName: string | null;
    anchorStyle: string | null;
    category: string | null;
    goalGmv: number;
    scheduledStart: string | null;
    startedAt: string | null;
    endedAt: string | null;
    status: LiveSessionStatus;
    liveUrl: string | null;
    remark: string | null;
    createdBy: string | null;
    createdAt: string;
    updatedAt: string;
}

/** 脚本片段扩展元信息 */
export interface ScriptSegmentMetadata {
    interactionType?: string;
    emergencyType?: string;
    closingType?: string;
    [key: string]: unknown;
}

/** 脚本片段（ScriptSegmentEntity） */
export interface ScriptSegment {
    id: string;
    tenantId: string;
    sessionId: string;
    type: ScriptSegmentType;
    title: string;
    content: string;
    sortOrder: number;
    durationSec: number;
    productId: string | null;
    templateId: string | null;
    prompterFontSize: number;
    prompterScrollSpeed: number;
    metadata: ScriptSegmentMetadata | null;
    isEdited: boolean;
    createdAt: string;
    updatedAt: string;
}

/** 脚本模板变量定义 */
export interface ScriptTemplateVariable {
    name: string;
    description: string;
    defaultValue?: string;
}

/** 脚本模板（ScriptTemplateEntity） */
export interface ScriptTemplate {
    id: string;
    tenantId: string;
    name: string;
    type: ScriptSegmentType;
    platform: string | null;
    anchorStyle: string | null;
    content: string;
    variables: ScriptTemplateVariable[] | null;
    isSystem: boolean;
    useCount: number;
    createdBy: string | null;
    createdAt: string;
    updatedAt: string;
}

/** 用于生成脚本的商品信息（FAB 法则） */
export interface ProductInfoForScript {
    name: string;
    description?: string;
    originalPrice?: number;
    livePrice?: number;
    stock?: number;
    category?: string;
    sellingPoints?: string[];
}

// ── 请求 DTO（与后端 class-validator DTO 字段一致） ──

export interface CreateLiveSessionRequest {
    title: string;
    platform?: LivePlatform;
    anchorName?: string;
    anchorStyle?: string;
    category?: string;
    goalGmv?: number;
    scheduledStart?: string;
    liveUrl?: string;
    remark?: string;
}

export interface UpdateLiveSessionRequest extends Partial<CreateLiveSessionRequest> {
    startedAt?: string;
    endedAt?: string;
    status?: LiveSessionStatus;
}

export interface GenerateScriptRequest {
    sessionId: string;
    segmentTypes?: ScriptSegmentType[];
    productInfo?: ProductInfoForScript;
    variantCount?: number;
    overwrite?: boolean;
    productId?: string;
}

export interface UpdateScriptSegmentRequest {
    title?: string;
    content?: string;
    durationSec?: number;
    sortOrder?: number;
    prompterFontSize?: number;
    prompterScrollSpeed?: number;
}

export interface CreateScriptTemplateRequest {
    name: string;
    type: ScriptSegmentType;
    platform?: string;
    anchorStyle?: string;
    content: string;
    variables?: ScriptTemplateVariable[];
}

/** 提词器数据（GET /live-script/sessions/:sessionId/prompter） */
export interface PrompterData {
    session: LiveSession;
    segments: ScriptSegment[];
    totalDurationSec: number;
}

/** 会话列表分页响应 */
export interface LiveSessionListResponse {
    items: LiveSession[];
    total: number;
}

// ── 显示标签与颜色映射 ──

export const LIVE_SESSION_STATUS_LABELS: Record<LiveSessionStatus, string> = {
    draft: '草稿',
    scheduled: '已排期',
    live: '直播中',
    ended: '已结束',
    cancelled: '已取消',
};

export const LIVE_PLATFORM_LABELS: Record<LivePlatform, string> = {
    douyin: '抖音',
    kuaishou: '快手',
    video_account: '视频号',
    other: '其他',
};

export const SCRIPT_SEGMENT_TYPE_LABELS: Record<ScriptSegmentType, string> = {
    opening: '开场白',
    product_intro: '产品介绍',
    interaction: '互动话术',
    closing: '促单话术',
    emergency: '应急话术',
    transition: '过渡话术',
    warmup: '暖场话术',
};
