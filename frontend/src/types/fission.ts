/**
 * 私域裂变工具前端类型定义。
 *
 * 与后端 fission 模块实体保持一致。
 * 后端来源：
 * - backend/src/modules/fission/entities/fission-activity.entity.ts
 * - backend/src/modules/fission/entities/inviter.entity.ts
 * - backend/src/modules/fission/entities/invitee.entity.ts
 * - backend/src/modules/fission/entities/reward.entity.ts
 */

/** 裂变活动状态 */
export type FissionActivityStatus = 'draft' | 'active' | 'paused' | 'ended' | 'archived';

/** 被邀请人状态 */
export type InviteeStatus =
    | 'invited'
    | 'joined'
    | 'reward_pending'
    | 'reward_paid'
    | 'rejected';

/** 奖励类型 */
export type RewardType = 'coupon' | 'gift' | 'cash' | 'points' | 'custom';

/** 奖励状态 */
export type RewardStatus = 'pending' | 'issued' | 'claimed' | 'expired';

/** 奖励接收方类型 */
export type RewardRecipient = 'inviter' | 'invitee';

/** 阶梯奖励配置 */
export interface StepReward {
    step: number;
    rewardType: RewardType;
    rewardName: string;
    rewardValue?: string;
}

/** 活动规则配置 */
export interface FissionRulesConfig {
    /** 邀请目标人数 */
    inviteTarget: number;
    /** 阶梯奖励 */
    stepRewards: StepReward[];
    /** 单个邀请人最多邀请人数 */
    maxInviteesPerInviter?: number;
}

/** 防刷规则配置 */
export interface AntiCheatRules {
    /** 设备指纹检测 */
    deviceFingerprint: boolean;
    /** 同 IP 注册限制 */
    ipLimit: number;
    /** 行为分析 */
    behaviorAnalysis: boolean;
    /** 黑名单自动加入 */
    autoBlacklist: boolean;
}

/**
 * 裂变活动信息。
 */
export interface FissionActivityInfo {
    id: string;
    tenantId: string;
    name: string;
    code: string;
    description: string | null;
    status: FissionActivityStatus;
    startAt: string;
    endAt: string;
    /** JSON 字符串：FissionRulesConfig */
    rules: string;
    /** JSON 字符串：AntiCheatRules */
    antiCheatRules: string;
    posterTemplateId: string | null;
    createdBy: string;
    inviterCount: number;
    inviteeCount: number;
    rewardCount: number;
    createdAt: string;
    updatedAt: string;
}

/**
 * 邀请人信息。
 */
export interface InviterInfo {
    id: string;
    tenantId: string;
    activityId: string;
    externalContactId: string | null;
    name: string;
    mobile: string | null;
    inviteCode: string;
    posterUrl: string | null;
    progress: number;
    unlockedRewards: number;
    deviceFingerprint: string | null;
    ipAddress: string | null;
    isBlacklisted: boolean;
    blacklistReason: string | null;
    createdAt: string;
    updatedAt: string;
}

/**
 * 被邀请人信息。
 */
export interface InviteeInfo {
    id: string;
    tenantId: string;
    activityId: string;
    inviterId: string;
    name: string;
    mobile: string | null;
    status: InviteeStatus;
    deviceFingerprint: string | null;
    ipAddress: string | null;
    joinedAt: string | null;
    rejectReason: string | null;
    createdAt: string;
    updatedAt: string;
}

/**
 * 奖励信息。
 */
export interface RewardInfo {
    id: string;
    tenantId: string;
    activityId: string;
    recipientType: RewardRecipient;
    recipientId: string;
    step: number;
    rewardType: RewardType;
    rewardName: string;
    rewardValue: string | null;
    status: RewardStatus;
    issuedAt: string | null;
    claimedAt: string | null;
    expiresAt: string | null;
    createdAt: string;
    updatedAt: string;
}

/**
 * 海报生成请求。
 */
export interface PosterGenerateResult {
    inviterId: string;
    posterUrl: string;
    qrCodeUrl: string;
    expireAt: string | null;
}

// ── 请求 DTO ──

export interface CreateFissionActivityRequest {
    name: string;
    code: string;
    description?: string;
    startAt: string;
    endAt: string;
    rules: FissionRulesConfig;
    antiCheatRules?: AntiCheatRules;
    posterTemplateId?: string;
}

export type UpdateFissionActivityRequest = Partial<CreateFissionActivityRequest> & {
    status?: FissionActivityStatus;
};

export interface CreateInviterRequest {
    activityId: string;
    externalContactId?: string;
    name: string;
    mobile?: string;
    deviceFingerprint?: string;
    ipAddress?: string;
}

export interface CreateInviteeRequest {
    activityId: string;
    inviterId: string;
    name: string;
    mobile?: string;
    deviceFingerprint?: string;
    ipAddress?: string;
}

export interface IssueRewardRequest {
    activityId: string;
    recipientType: RewardRecipient;
    recipientId: string;
    step: number;
    rewardType: RewardType;
    rewardName: string;
    rewardValue?: string;
    expiresAt?: string;
}

export interface BlacklistActionRequest {
    inviterId: string;
    action: 'add' | 'remove';
    reason?: string;
}

export interface GeneratePosterRequest {
    inviterId: string;
    templateId?: string;
    /** 自定义海报内容（覆盖模板） */
    customContent?: {
        title?: string;
        subtitle?: string;
        avatarUrl?: string;
    };
}

export interface QueryActivitiesParams {
    status?: FissionActivityStatus;
    keyword?: string;
    page?: number;
    limit?: number;
}

// ── 分页响应 ──

export interface PaginatedActivities {
    items: FissionActivityInfo[];
    total: number;
}

export interface PaginatedInviters {
    items: InviterInfo[];
    total: number;
}

export interface PaginatedInvitees {
    items: InviteeInfo[];
    total: number;
}

// ── 标签映射 ──

export const FISSION_STATUS_LABELS: Record<FissionActivityStatus, string> = {
    draft: '草稿',
    active: '进行中',
    paused: '已暂停',
    ended: '已结束',
    archived: '已归档',
};

export const INVITEE_STATUS_LABELS: Record<InviteeStatus, string> = {
    invited: '已邀请',
    joined: '已加入',
    reward_pending: '奖励待发放',
    reward_paid: '奖励已发放',
    rejected: '已拒绝',
};

export const REWARD_TYPE_LABELS: Record<RewardType, string> = {
    coupon: '优惠券',
    gift: '实物礼品',
    cash: '现金红包',
    points: '积分',
    custom: '自定义',
};

export const REWARD_STATUS_LABELS: Record<RewardStatus, string> = {
    pending: '待发放',
    issued: '已发放',
    claimed: '已领取',
    expired: '已过期',
};

export const REWARD_RECIPIENT_LABELS: Record<RewardRecipient, string> = {
    inviter: '邀请人',
    invitee: '被邀请人',
};
