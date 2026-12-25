/**
 * 多平台收益归集前端类型定义。
 *
 * 与后端 revenue 模块实体保持一致。
 * 后端来源：
 * - backend/src/modules/revenue/entities/revenue-source.entity.ts
 * - backend/src/modules/revenue/entities/revenue-account.entity.ts
 * - backend/src/modules/revenue/entities/revenue-record.entity.ts
 */

/** 收益平台 */
export type RevenuePlatform =
    | 'douyin'
    | 'xiaohongshu'
    | 'bilibili'
    | 'wechat_channels'
    | 'kuaishou';

/** 采集模式 */
export type CollectionMode = 'api' | 'manual' | 'webhook';

/** 同步状态 */
export type SyncStatus = 'idle' | 'syncing' | 'success' | 'failed';

/** 账户类型 */
export type RevenueAccountType = 'settlement' | 'commission' | 'withdraw';

/** 账户所有者类型 */
export type RevenueAccountOwnerType = 'creator' | 'mcn' | 'platform';

/** 收益类型 */
export type RevenueType =
    | 'creator_incentive'
    | 'brand_cooperation'
    | 'charging'
    | 'video_share'
    | 'live_gift'
    | 'other';

/** 收益记录状态 */
export type RevenueRecordStatus =
    | 'pending'
    | 'confirmed'
    | 'reconciled'
    | 'disputed';

/** 收益源 */
export interface RevenueSource {
    id: string;
    tenantId: string;
    platform: RevenuePlatform;
    accountName: string;
    accountId: string;
    collectionMode: CollectionMode;
    apiCredentials: string | null;
    lastSyncedAt: string | null;
    lastSyncStatus: SyncStatus;
    status: 'active' | 'inactive';
    remark: string | null;
    createdAt: string;
    updatedAt: string;
}

/** 收益账户 */
export interface RevenueAccount {
    id: string;
    tenantId: string;
    accountType: RevenueAccountType;
    ownerType: RevenueAccountOwnerType;
    ownerId: string;
    ownerName: string;
    balance: number;
    frozenBalance: number;
    totalCredited: number;
    totalWithdrawn: number;
    createdAt: string;
    updatedAt: string;
}

/** 收益记录 */
export interface RevenueRecord {
    id: string;
    tenantId: string;
    sourceId: string;
    accountId: string;
    externalRecordId: string | null;
    revenueType: RevenueType;
    amount: number;
    recordDate: string;
    description: string;
    rawPayload: Record<string, unknown> | null;
    status: RevenueRecordStatus;
    entryMode: 'auto' | 'manual';
    createdAt: string;
    updatedAt: string;
}

/** 收益汇总 */
export interface RevenueSummary {
    totalAmount: number;
    confirmedAmount: number;
    pendingAmount: number;
    byPlatform: Array<{ platform: RevenuePlatform; amount: number; count: number }>;
    byType: Array<{ revenueType: RevenueType; amount: number; count: number }>;
}

/** 平台标签映射 */
export const PLATFORM_LABELS: Record<RevenuePlatform, string> = {
    douyin: '抖音',
    xiaohongshu: '小红书',
    bilibili: 'B站',
    wechat_channels: '视频号',
    kuaishou: '快手',
};

/** 收益类型标签映射 */
export const REVENUE_TYPE_LABELS: Record<RevenueType, string> = {
    creator_incentive: '创作者激励',
    brand_cooperation: '品牌合作',
    charging: '充电/打赏',
    video_share: '视频分成',
    live_gift: '直播礼物',
    other: '其他',
};

/** 收益记录状态标签映射 */
export const REVENUE_RECORD_STATUS_LABELS: Record<RevenueRecordStatus, string> = {
    pending: '待确认',
    confirmed: '已确认',
    reconciled: '已对账',
    disputed: '有争议',
};

/** 同步状态标签映射 */
export const SYNC_STATUS_LABELS: Record<SyncStatus, string> = {
    idle: '未同步',
    syncing: '同步中',
    success: '同步成功',
    failed: '同步失败',
};
