/**
 * 创作者经济深度（Task 48-52）前端类型定义。
 *
 * 与后端 creator-economy 模块实体保持一致。
 * 后端来源：
 * - backend/src/modules/creator-economy/entities/kol-tier.entity.ts
 * - backend/src/modules/creator-economy/entities/growth.entity.ts
 * - backend/src/modules/creator-economy/entities/creator-contract.entity.ts
 * - backend/src/modules/creator-economy/entities/mcn.entity.ts
 * - backend/src/modules/creator-economy/entities/incentive.entity.ts
 */

// ── Task 48 KOL 分层 ──

export type KOLTierLevel = 'S' | 'A' | 'B' | 'C' | 'D';
export type KOLTrend = 'up' | 'stable' | 'down';
export type KOLStatus = 'active' | 'paused' | 'terminated' | 'pending';
export type PlatformType =
    | 'douyin' | 'xiaohongshu' | 'bilibili' | 'weishi'
    | 'kuaishou' | 'wechat_video' | 'weibo' | 'other';

export interface TierCriteria {
    id: string;
    tenantId: string;
    level: KOLTierLevel;
    levelName: string;
    followersMin: number;
    followersMax: number | null;
    engagementRateMin: number;
    commercialValueMin: number;
    tierWeight: number;
    tierBenefits: string | null;
    isActive: boolean;
    createdAt: string;
    updatedAt: string;
}

export interface KOLProfile {
    id: string;
    tenantId: string;
    creatorName: string;
    realName: string | null;
    platform: PlatformType;
    platformAccount: string | null;
    platformUrl: string | null;
    avatarUrl: string | null;
    currentTier: KOLTierLevel;
    followersCount: number;
    engagementRate: number;
    commercialValue: number;
    monthlyOrders: number;
    contentTags: string[];
    contactInfo: string | null;
    trend: KOLTrend;
    status: KOLStatus;
    tierEvaluatedAt: string | null;
    remark: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface TierDistribution {
    level: KOLTierLevel;
    levelName: string;
    count: number;
    percentage: number;
}

export interface KOLListResponse {
    items: KOLProfile[];
    total: number;
}

export interface KOLListParams {
    tier?: KOLTierLevel;
    platform?: PlatformType;
    status?: KOLStatus;
    keyword?: string;
    page?: number;
    limit?: number;
}

// ── Task 49 创作者成长体系 ──

export type GrowthTaskType = 'daily' | 'weekly' | 'monthly' | 'achievement' | 'special';
export type GrowthTaskStatus = 'active' | 'inactive';
export type AchievementRarity = 'common' | 'rare' | 'epic' | 'legendary';

export interface GrowthLevel {
    id: string;
    tenantId: string;
    level: number;
    levelName: string;
    expRequired: number;
    levelIcon: string | null;
    benefits: string | null;
    commissionBonus: number;
    trafficBoost: number;
    orderPriority: number;
    isMilestone: boolean;
    createdAt: string;
    updatedAt: string;
}

export interface GrowthTask {
    id: string;
    tenantId: string;
    taskName: string;
    taskDescription: string | null;
    taskType: GrowthTaskType;
    targetValue: number;
    targetUnit: string;
    rewardExp: number;
    taskIcon: string | null;
    status: GrowthTaskStatus;
    sortOrder: number;
    createdAt: string;
    updatedAt: string;
}

export interface Achievement {
    id: string;
    tenantId: string;
    achievementName: string;
    achievementDescription: string | null;
    achievementIcon: string;
    rarity: AchievementRarity;
    unlockCondition: string | null;
    rewardExp: number;
    status: string;
    createdAt: string;
    updatedAt: string;
}

export interface CompletedTaskRecord {
    taskId: string;
    completedAt: string;
    count: number;
}

export interface GrowthPath {
    id: string;
    tenantId: string;
    creatorId: string;
    currentLevel: number;
    currentExp: number;
    unlockedAchievements: string[];
    completedTasks: CompletedTaskRecord[];
    consecutiveDays: number;
    lastCheckinDate: string | null;
    totalExpEarned: number;
    createdAt: string;
    updatedAt: string;
}

// ── Task 50 创作者签约管理 ──

export type CreatorContractType =
    | 'exclusive' | 'non_exclusive' | 'incubation'
    | 'brokerage' | 'revenue_share' | 'mcn';

export type CreatorContractStatus =
    | 'draft' | 'pending_sign' | 'active'
    | 'expiring_soon' | 'expired' | 'terminated' | 'voided';

export type CreatorSignerRole = 'creator' | 'company' | 'witness';
export type CreatorSignMethod = 'electronic' | 'handwritten' | 'seal';
export type CreatorSignatureStatus = 'pending' | 'signed' | 'rejected';

export interface CreatorContractTemplate {
    id: string;
    tenantId: string;
    templateName: string;
    contractType: CreatorContractType;
    content: string;
    variables: Array<{ name: string; label: string; required: boolean; defaultValue?: string }>;
    version: string;
    isDefault: boolean;
    status: 'active' | 'inactive';
    description: string | null;
    createdBy: string;
    createdAt: string;
    updatedAt: string;
}

export interface CreatorContractClause {
    id: string;
    tenantId: string;
    clauseName: string;
    clauseType: string;
    content: string;
    isRequired: boolean;
    sortOrder: number;
    createdAt: string;
    updatedAt: string;
}

export interface CreatorContract {
    id: string;
    tenantId: string;
    contractNumber: string;
    title: string;
    contractType: CreatorContractType;
    creatorId: string;
    creatorName: string;
    templateId: string | null;
    content: string;
    variables: Record<string, string>;
    status: CreatorContractStatus;
    drafterId: string;
    drafterName: string;
    signedDate: string | null;
    effectiveDate: string | null;
    expiryDate: string | null;
    revenueShareRate: number;
    depositAmount: number;
    terminationTerms: string | null;
    remark: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface CreatorSignature {
    id: string;
    tenantId: string;
    contractId: string;
    signerRole: CreatorSignerRole;
    signerId: string;
    signerName: string;
    signMethod: CreatorSignMethod;
    signatureImage: string | null;
    signedAt: string | null;
    status: CreatorSignatureStatus;
    rejectReason: string | null;
    ipAddress: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface CreatorContractListParams {
    status?: CreatorContractStatus;
    contractType?: CreatorContractType;
    creatorId?: string;
    keyword?: string;
    expiringSoon?: boolean;
    page?: number;
    limit?: number;
}

export interface CreatorContractListResponse {
    items: CreatorContract[];
    total: number;
}

// ── Task 51 MCN 机构管理 ──

export type MCNAgencyRating = 'AAA' | 'AA' | 'A' | 'B' | 'C';
export type MCNAgencyStatus = 'active' | 'suspended' | 'dissolved';
export type MCNMemberRole = 'creator' | 'manager' | 'operator' | 'anchor' | 'leader';
export type MCNMemberStatus = 'active' | 'inactive' | 'left';
export type RevenueShareType = 'fixed' | 'percentage' | 'hybrid';
export type MCNRevenueStatus = 'pending' | 'settled' | 'disputed';

export interface MCNAgency {
    id: string;
    tenantId: string;
    agencyName: string;
    agencyCode: string | null;
    creditCode: string | null;
    contactPerson: string | null;
    contactPhone: string | null;
    contactEmail: string | null;
    address: string | null;
    rating: MCNAgencyRating;
    status: MCNAgencyStatus;
    totalFollowers: number;
    monthlyRevenue: number;
    memberCount: number;
    foundedDate: string | null;
    description: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface MCNMember {
    id: string;
    tenantId: string;
    agencyId: string;
    creatorId: string | null;
    memberName: string;
    role: MCNMemberRole;
    joinedAt: string;
    leftAt: string | null;
    status: MCNMemberStatus;
    contributionScore: number;
    shareRate: number;
    remark: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface MCNRevenue {
    id: string;
    tenantId: string;
    agencyId: string;
    memberId: string | null;
    revenueName: string;
    shareType: RevenueShareType;
    totalAmount: number;
    agencyAmount: number;
    memberAmount: number;
    agencyRate: number;
    memberRate: number;
    settlementPeriod: string;
    status: MCNRevenueStatus;
    settledAt: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface MCNPerformance {
    id: string;
    tenantId: string;
    agencyId: string;
    memberId: string;
    memberName: string;
    period: string;
    contentCount: number;
    orderCount: number;
    revenueAmount: number;
    overallScore: number;
    rankInAgency: number;
    comment: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface MCNAgencyListParams {
    rating?: MCNAgencyRating;
    status?: MCNAgencyStatus;
    keyword?: string;
    page?: number;
    limit?: number;
}

export interface MCNAgencyListResponse {
    items: MCNAgency[];
    total: number;
}

export interface MCNMemberListParams {
    role?: MCNMemberRole;
    status?: MCNMemberStatus;
}

export interface MCNMemberListResponse {
    items: MCNMember[];
    total: number;
}

// ── Task 52 创作者激励计划 ──

export type IncentivePlanType = 'growth' | 'revenue' | 'content' | 'activity' | 'retention';
export type IncentivePlanStatus = 'draft' | 'active' | 'paused' | 'completed' | 'expired';
export type IncentiveRewardType = 'cash' | 'exp' | 'traffic' | 'gift' | 'commission' | 'badge';
export type IncentiveRecordStatus = 'pending' | 'issued' | 'failed' | 'cancelled';
export type IncentivePeriodType = 'once' | 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly';

export interface IncentivePlan {
    id: string;
    tenantId: string;
    planName: string;
    planType: IncentivePlanType;
    description: string | null;
    periodType: IncentivePeriodType;
    startDate: string;
    endDate: string;
    totalBudget: number;
    spentBudget: number;
    participantCount: number;
    targetCount: number;
    status: IncentivePlanStatus;
    createdBy: string;
    createdByName: string;
    applicableTiers: string[];
    satisfactionScore: number;
    createdAt: string;
    updatedAt: string;
}

export interface IncentiveReward {
    id: string;
    tenantId: string;
    planId: string;
    rewardName: string;
    rewardType: IncentiveRewardType;
    thresholdValue: number;
    thresholdDesc: string | null;
    rewardAmount: number;
    rewardValue: number;
    quotaLimit: number;
    issuedCount: number;
    sortOrder: number;
    isActive: boolean;
    createdAt: string;
    updatedAt: string;
}

export interface IncentiveRecord {
    id: string;
    tenantId: string;
    planId: string;
    rewardId: string;
    creatorId: string;
    creatorName: string;
    rewardName: string;
    rewardType: IncentiveRewardType;
    issuedAmount: number;
    issuedValue: number;
    triggerValue: number;
    status: IncentiveRecordStatus;
    issuedAt: string | null;
    issuedBy: string | null;
    failReason: string | null;
    remark: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface IncentivePlanListParams {
    planType?: IncentivePlanType;
    status?: IncentivePlanStatus;
    keyword?: string;
    page?: number;
    limit?: number;
}

export interface IncentivePlanListResponse {
    items: IncentivePlan[];
    total: number;
}

export interface IncentiveRecordListParams {
    planId?: string;
    creatorId?: string;
    status?: IncentiveRecordStatus;
    page?: number;
    limit?: number;
}

export interface IncentiveRecordListResponse {
    items: IncentiveRecord[];
    total: number;
}

export interface IncentivePlanAnalytics {
    planId: string;
    totalRecords: number;
    issuedRecords: number;
    pendingRecords: number;
    failedRecords: number;
    totalIssuedAmount: number;
    budgetUsageRate: number;
    participantRate: number;
    averageSatisfaction: number;
}
