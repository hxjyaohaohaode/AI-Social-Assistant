/**
 * 企微 SCRM 前端类型定义。
 *
 * 与后端 scrm 模块实体保持一致。
 * 后端来源：
 * - backend/src/modules/scrm/entities/external-contact.entity.ts
 * - backend/src/modules/scrm/entities/staff.entity.ts
 * - backend/src/modules/scrm/entities/chat-record.entity.ts
 * - backend/src/modules/scrm/entities/contact-tag.entity.ts
 * - backend/src/modules/scrm/entities/tag-group.entity.ts
 * - backend/src/modules/scrm/entities/tag-rule.entity.ts
 * - backend/src/modules/scrm/entities/customer-profile.entity.ts
 */

/** 客户添加来源 */
export type ExternalContactSource = 'qr_code' | 'share' | 'group' | 'import' | 'other';

/** 客户状态 */
export type ExternalContactStatus = 'active' | 'lost' | 'transferred' | 'blacklisted';

/** 员工状态 */
export type StaffStatus = 'active' | 'resigned' | 'suspended';

/** 员工在线状态 */
export type StaffOnlineStatus = 'online' | 'offline';

/** 聊天消息方向 */
export type ChatMessageDirection = 'incoming' | 'outgoing';

/** 聊天消息类型 */
export type ChatMessageType =
    | 'text'
    | 'image'
    | 'voice'
    | 'video'
    | 'link'
    | 'file'
    | 'mini_program';

/** 聊天记录审计状态 */
export type ChatRecordStatus = 'normal' | 'keyword_alert' | 'sensitive_alert' | 'reviewed';

/** 标签维度 */
export type TagDimension = 'basic' | 'behavior' | 'interest' | 'value' | 'custom';

/** 标签规则触发类型 */
export type TagRuleTrigger = 'behavior' | 'schedule' | 'event';

/** 标签规则状态 */
export type TagRuleStatus = 'active' | 'inactive';

/**
 * 员工信息。
 */
export interface StaffInfo {
    id: string;
    tenantId: string;
    userid: string;
    name: string;
    avatar: string | null;
    /** JSON 字符串：部门数组 */
    department: string;
    position: string | null;
    mobile: string | null;
    status: StaffStatus;
    onlineStatus: StaffOnlineStatus;
    maxContacts: number;
    contactCount: number;
    lastSyncedAt: string | null;
    createdAt: string;
    updatedAt: string;
}

/**
 * 外部联系人（客户）信息。
 */
export interface ExternalContactInfo {
    id: string;
    tenantId: string;
    externalUserId: string;
    staffId: string;
    name: string;
    remark: string | null;
    avatar: string | null;
    source: ExternalContactSource;
    status: ExternalContactStatus;
    /** JSON 字符串：标签 ID 数组 */
    tagIds: string;
    addedAt: string | null;
    lastSyncedAt: string | null;
    /** JSON 字符串：扩展信息 */
    extra: string;
    createdAt: string;
    updatedAt: string;
}

/**
 * 聊天记录信息。
 */
export interface ChatRecordInfo {
    id: string;
    tenantId: string;
    msgId: string;
    staffId: string;
    externalUserId: string;
    direction: ChatMessageDirection;
    msgType: ChatMessageType;
    content: string;
    msgTime: string;
    /** JSON 字符串：命中关键词数组 */
    hitKeywords: string;
    status: ChatRecordStatus;
    reviewRemark: string | null;
    createdAt: string;
    updatedAt: string;
}

/**
 * 标签分组信息。
 */
export interface TagGroupInfo {
    id: string;
    tenantId: string;
    name: string;
    code: string;
    description: string | null;
    sortOrder: number;
    createdAt: string;
    updatedAt: string;
}

/**
 * 客户标签信息。
 */
export interface ContactTagInfo {
    id: string;
    tenantId: string;
    name: string;
    code: string;
    dimension: TagDimension;
    groupId: string | null;
    color: string;
    description: string | null;
    isSystem: boolean;
    sortOrder: number;
    contactCount: number;
    createdAt: string;
    updatedAt: string;
}

/** 单条规则条件 */
export interface TagRuleCondition {
    field: string;
    op: '>' | '>=' | '<' | '<=' | 'eq' | 'neq' | 'contains' | 'in';
    value: string | number | Array<string | number>;
}

/**
 * 标签规则信息。
 */
export interface TagRuleInfo {
    id: string;
    tenantId: string;
    name: string;
    description: string | null;
    triggerType: TagRuleTrigger;
    /** JSON 字符串：TagRuleCondition[] */
    conditions: string;
    /** JSON 字符串：目标标签 ID 数组 */
    targetTagIds: string;
    cronExpr: string | null;
    status: TagRuleStatus;
    lastExecutedAt: string | null;
    hitCount: number;
    createdAt: string;
    updatedAt: string;
}

/**
 * 客户画像信息。
 */
export interface CustomerProfileInfo {
    id: string;
    tenantId: string;
    externalContactId: string;
    score: number;
    rfmScore: string | null;
    tier: string | null;
    /** JSON 字符串：完整画像 */
    profile: string;
    lastUpdatedAt: string | null;
    createdAt: string;
    updatedAt: string;
}

// ── 请求 DTO ──

export interface CreateStaffRequest {
    userid: string;
    name: string;
    avatar?: string;
    department?: string[];
    position?: string;
    mobile?: string;
    maxContacts?: number;
}

export type UpdateStaffRequest = Partial<CreateStaffRequest> & {
    status?: StaffStatus;
};

export interface CreateExternalContactRequest {
    externalUserId: string;
    staffId: string;
    name: string;
    remark?: string;
    avatar?: string;
    source?: ExternalContactSource;
    tagIds?: string[];
    addedAt?: string;
}

export type UpdateExternalContactRequest = Partial<Omit<CreateExternalContactRequest, 'externalUserId' | 'staffId'>> & {
    status?: ExternalContactStatus;
};

export interface TransferContactsRequest {
    fromStaffId: string;
    toStaffId: string;
    contactIds?: string[];
}

export interface CreateTagRequest {
    name: string;
    code: string;
    dimension?: TagDimension;
    groupId?: string;
    color?: string;
    description?: string;
    sortOrder?: number;
}

export type UpdateTagRequest = Partial<CreateTagRequest>;

export interface CreateTagGroupRequest {
    name: string;
    code: string;
    description?: string;
    sortOrder?: number;
}

export type UpdateTagGroupRequest = Partial<CreateTagGroupRequest>;

export interface CreateTagRuleRequest {
    name: string;
    description?: string;
    triggerType: TagRuleTrigger;
    conditions: TagRuleCondition[];
    targetTagIds: string[];
    cronExpr?: string;
    status?: TagRuleStatus;
}

export type UpdateTagRuleRequest = Partial<CreateTagRuleRequest>;

export interface BatchTagContactsRequest {
    contactIds: string[];
    tagIds: string[];
    action: 'add' | 'remove';
}

export interface UpdateCustomerProfileRequest {
    score?: number;
    rfmScore?: string;
    tier?: string;
    profile?: Record<string, unknown>;
}

export interface QueryChatRecordsParams {
    staffId?: string;
    externalUserId?: string;
    status?: ChatRecordStatus;
    page?: number;
    limit?: number;
}

export interface QueryContactsParams {
    staffId?: string;
    status?: ExternalContactStatus;
    keyword?: string;
    page?: number;
    limit?: number;
}

// ── 分页响应 ──

export interface PaginatedContacts {
    items: ExternalContactInfo[];
    total: number;
}

export interface PaginatedChatRecords {
    items: ChatRecordInfo[];
    total: number;
}

export interface TagDistributionItem {
    tagId: string;
    tagName: string;
    dimension: TagDimension;
    contactCount: number;
    percentage: number;
}

// ── 标签映射 ──

export const STAFF_STATUS_LABELS: Record<StaffStatus, string> = {
    active: '在职',
    resigned: '离职',
    suspended: '停用',
};

export const STAFF_ONLINE_LABELS: Record<StaffOnlineStatus, string> = {
    online: '在线',
    offline: '离线',
};

export const CONTACT_SOURCE_LABELS: Record<ExternalContactSource, string> = {
    qr_code: '二维码',
    share: '分享添加',
    group: '群聊添加',
    import: '批量导入',
    other: '其他',
};

export const CONTACT_STATUS_LABELS: Record<ExternalContactStatus, string> = {
    active: '跟进中',
    lost: '已流失',
    transferred: '已转交',
    blacklisted: '黑名单',
};

export const CHAT_DIRECTION_LABELS: Record<ChatMessageDirection, string> = {
    incoming: '接收',
    outgoing: '发送',
};

export const CHAT_MSG_TYPE_LABELS: Record<ChatMessageType, string> = {
    text: '文本',
    image: '图片',
    voice: '语音',
    video: '视频',
    link: '链接',
    file: '文件',
    mini_program: '小程序',
};

export const CHAT_STATUS_LABELS: Record<ChatRecordStatus, string> = {
    normal: '正常',
    keyword_alert: '关键词告警',
    sensitive_alert: '敏感词告警',
    reviewed: '已审核',
};

export const TAG_DIMENSION_LABELS: Record<TagDimension, string> = {
    basic: '基础属性',
    behavior: '行为标签',
    interest: '兴趣标签',
    value: '价值标签',
    custom: '自定义',
};

export const TAG_RULE_TRIGGER_LABELS: Record<TagRuleTrigger, string> = {
    behavior: '行为触发',
    schedule: '定时计算',
    event: '事件触发',
};

export const TAG_RULE_STATUS_LABELS: Record<TagRuleStatus, string> = {
    active: '启用',
    inactive: '停用',
};
