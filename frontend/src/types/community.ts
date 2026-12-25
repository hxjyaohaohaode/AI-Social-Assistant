/**
 * 社群管理前端类型定义。
 *
 * 与后端 community 模块实体保持一致。
 * 后端来源：
 * - backend/src/modules/community/entities/group.entity.ts
 * - backend/src/modules/community/entities/group-member.entity.ts
 * - backend/src/modules/community/entities/group-message.entity.ts
 * - backend/src/modules/community/entities/group-activity.entity.ts
 */

/** 社群状态 */
export type GroupStatus = 'active' | 'paused' | 'archived';

/** 群成员状态 */
export type GroupMemberStatus = 'active' | 'kicked' | 'muted' | 'left';

/** 群消息类型 */
export type GroupMessageType = 'text' | 'image' | 'link' | 'mini_program';

/** 群消息发送者类型 */
export type GroupMessageSender = 'system' | 'member' | 'admin';

/** 活动统计周期 */
export type GroupActivityType = 'daily' | 'weekly' | 'monthly';

/** 自动踢人规则配置 */
export interface AutoKickRuleConfig {
    /** 沉默天数阈值（超过则触发） */
    silentDays: number;
    /** 踢人前是否提醒 */
    warnBeforeKick: boolean;
    /** 提醒提前天数 */
    warnDaysBefore?: number;
}

/** 社群规则配置（群规/欢迎语/自动回复） */
export interface GroupRuleConfig {
    rules?: string[];
    welcome?: string;
    autoReply?: Array<{ keyword: string; reply: string }>;
}

/**
 * 社群信息。
 */
export interface GroupInfo {
    id: string;
    tenantId: string;
    chatId: string;
    name: string;
    ownerStaffId: string;
    announcement: string | null;
    /** JSON 字符串：GroupRuleConfig */
    rules: string;
    status: GroupStatus;
    memberCount: number;
    /** JSON 字符串：AutoKickRuleConfig */
    autoKickRules: string;
    groupCreatedAt: string | null;
    lastSyncedAt: string | null;
    createdAt: string;
    updatedAt: string;
}

/**
 * 群成员信息。
 */
export interface GroupMemberInfo {
    id: string;
    tenantId: string;
    groupId: string;
    groupMemberId: string;
    /** 1=企业成员 2=外部联系人 */
    memberType: number;
    name: string;
    avatar: string | null;
    joinedAt: string;
    status: GroupMemberStatus;
    muteUntil: string | null;
    messageCount: number;
    lastActiveAt: string | null;
    isAdmin: boolean;
    isApproved: boolean;
    createdAt: string;
    updatedAt: string;
}

/**
 * 群消息信息。
 */
export interface GroupMessageInfo {
    id: string;
    tenantId: string;
    groupId: string;
    msgId: string;
    senderId: string;
    senderName: string | null;
    senderType: GroupMessageSender;
    msgType: GroupMessageType;
    content: string;
    msgTime: string;
    isScheduled: boolean;
    scheduledAt: string | null;
    createdAt: string;
    updatedAt: string;
}

/**
 * 社群活跃度统计。
 */
export interface GroupActivityInfo {
    id: string;
    tenantId: string;
    groupId: string;
    periodType: GroupActivityType;
    periodStart: string;
    periodEnd: string;
    messageCount: number;
    activeMemberCount: number;
    silentMemberCount: number;
    newMemberCount: number;
    leftMemberCount: number;
    createdAt: string;
    updatedAt: string;
}

/**
 * 活跃度汇总信息。
 */
export interface ActivitySummary {
    totalMembers: number;
    activeMembers: number;
    silentMembers: number;
    avgMessagesPerDay: number;
    last7DaysMessages: number;
    last30DaysMessages: number;
}

// ── 请求 DTO ──

export interface CreateGroupRequest {
    chatId: string;
    name: string;
    ownerStaffId: string;
    announcement?: string;
    rules?: GroupRuleConfig;
    autoKickRules?: AutoKickRuleConfig;
    groupCreatedAt?: string;
}

export type UpdateGroupRequest = Partial<Omit<CreateGroupRequest, 'chatId'>> & {
    status?: GroupStatus;
};

export interface BroadcastMessageRequest {
    groupIds: string[];
    msgType: GroupMessageType;
    content: string;
    scheduledAt?: string;
}

export interface MemberActionRequest {
    memberId: string;
    action: 'kick' | 'mute' | 'unmute' | 'set_admin' | 'unset_admin';
    muteDuration?: number; // 分钟
}

export interface ApproveMemberRequest {
    memberId: string;
    approved: boolean;
    reason?: string;
}

export interface AutoKickConfigRequest {
    groupId: string;
    rules: AutoKickRuleConfig;
}

export interface QueryGroupsParams {
    keyword?: string;
    status?: GroupStatus;
    page?: number;
    limit?: number;
}

// ── 分页响应 ──

export interface PaginatedGroups {
    items: GroupInfo[];
    total: number;
}

export interface PaginatedGroupMessages {
    items: GroupMessageInfo[];
    total: number;
}

// ── 标签映射 ──

export const GROUP_STATUS_LABELS: Record<GroupStatus, string> = {
    active: '运营中',
    paused: '已暂停',
    archived: '已归档',
};

export const MEMBER_STATUS_LABELS: Record<GroupMemberStatus, string> = {
    active: '在群',
    kicked: '已踢出',
    muted: '已禁言',
    left: '已退群',
};

export const GROUP_MSG_TYPE_LABELS: Record<GroupMessageType, string> = {
    text: '文本',
    image: '图片',
    link: '链接',
    mini_program: '小程序',
};

export const GROUP_MSG_SENDER_LABELS: Record<GroupMessageSender, string> = {
    system: '系统',
    member: '成员',
    admin: '管理员',
};

export const ACTIVITY_PERIOD_LABELS: Record<GroupActivityType, string> = {
    daily: '日',
    weekly: '周',
    monthly: '月',
};
