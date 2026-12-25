/**
 * 朋友圈营销前端类型定义。
 *
 * 与后端 moments 模块实体保持一致。
 * 后端来源：
 * - backend/src/modules/moments/entities/moment.entity.ts
 * - backend/src/modules/moments/entities/moment-schedule.entity.ts
 * - backend/src/modules/moments/entities/moment-asset.entity.ts
 */

/** 朋友圈内容类型 */
export type MomentContentType = 'text' | 'image' | 'video' | 'link' | 'mixed';

/** 朋友圈状态 */
export type MomentStatus = 'draft' | 'scheduled' | 'publishing' | 'published' | 'failed';

/** 排期状态 */
export type ScheduleStatus = 'pending' | 'publishing' | 'published' | 'failed';

/** 朋友圈素材类型 */
export type MomentAssetType = 'image' | 'video';

/**
 * 朋友圈信息。
 */
export interface MomentInfo {
    id: string;
    tenantId: string;
    title: string;
    content: string;
    contentType: MomentContentType;
    /** JSON 字符串：员工 ID 数组 */
    staffIds: string;
    linkUrl: string | null;
    linkTitle: string | null;
    linkDescription: string | null;
    linkCover: string | null;
    status: MomentStatus;
    scheduledAt: string | null;
    publishedAt: string | null;
    viewCount: number;
    likeCount: number;
    commentCount: number;
    createdBy: string;
    failReason: string | null;
    createdAt: string;
    updatedAt: string;
}

/**
 * 朋友圈排期信息。
 */
export interface MomentScheduleInfo {
    id: string;
    tenantId: string;
    momentId: string;
    staffId: string;
    scheduledAt: string;
    publishedAt: string | null;
    status: ScheduleStatus;
    failReason: string | null;
    createdAt: string;
    updatedAt: string;
}

/**
 * 朋友圈素材信息。
 */
export interface MomentAssetInfo {
    id: string;
    tenantId: string;
    momentId: string;
    assetType: MomentAssetType;
    url: string;
    thumbnailUrl: string | null;
    sortOrder: number;
    /** JSON 字符串：元信息（宽高/时长） */
    meta: string;
    createdAt: string;
    updatedAt: string;
}

/**
 * 朋友圈统计数据。
 */
export interface MomentAnalytics {
    momentId: string;
    viewCount: number;
    likeCount: number;
    commentCount: number;
    /** 互动率 = (点赞 + 评论) / 曝光 */
    interactionRate: number;
    /** 同账号同周期对比 */
    avgViewCount: number;
    avgLikeCount: number;
    avgCommentCount: number;
}

/**
 * 账号朋友圈汇总数据。
 */
export interface AccountMomentSummary {
    staffId: string;
    totalMoments: number;
    publishedCount: number;
    scheduledCount: number;
    failedCount: number;
    totalViewCount: number;
    totalLikeCount: number;
    totalCommentCount: number;
    avgInteractionRate: number;
}

/**
 * 日历视图项。
 */
export interface CalendarItem {
    momentId: string;
    title: string;
    staffIds: string[];
    scheduledAt: string;
    publishedAt: string | null;
    status: MomentStatus;
}

// ── 请求 DTO ──

export interface CreateMomentRequest {
    title: string;
    content: string;
    contentType?: MomentContentType;
    staffIds: string[];
    linkUrl?: string;
    linkTitle?: string;
    linkDescription?: string;
    linkCover?: string;
    scheduledAt?: string;
}

export type UpdateMomentRequest = Partial<CreateMomentRequest>;

export interface ScheduleMomentRequest {
    /** 每个员工的排期时间 */
    staffSchedules: Array<{ staffId: string; scheduledAt: string }>;
    /** 错峰间隔（分钟），默认 30 */
    staggerMinutes?: number;
}

export interface QueryMomentsParams {
    status?: MomentStatus;
    staffId?: string;
    contentType?: MomentContentType;
    keyword?: string;
    startDate?: string;
    endDate?: string;
    page?: number;
    limit?: number;
}

export interface CalendarParams {
    start: string;
    end: string;
}

// ── 分页响应 ──

export interface PaginatedMoments {
    items: MomentInfo[];
    total: number;
}

// ── 标签映射 ──

export const MOMENT_CONTENT_TYPE_LABELS: Record<MomentContentType, string> = {
    text: '纯文本',
    image: '图片',
    video: '视频',
    link: '链接',
    mixed: '图文混合',
};

export const MOMENT_STATUS_LABELS: Record<MomentStatus, string> = {
    draft: '草稿',
    scheduled: '已排期',
    publishing: '发布中',
    published: '已发布',
    failed: '发布失败',
};

export const SCHEDULE_STATUS_LABELS: Record<ScheduleStatus, string> = {
    pending: '待发布',
    publishing: '发布中',
    published: '已发布',
    failed: '发布失败',
};

export const MOMENT_ASSET_TYPE_LABELS: Record<MomentAssetType, string> = {
    image: '图片',
    video: '视频',
};
