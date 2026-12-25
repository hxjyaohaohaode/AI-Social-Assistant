/**
 * 收益分成系统前端类型定义。
 *
 * 与后端 commission 模块实体保持一致。
 * 后端来源：
 * - backend/src/modules/commission/entities/commission-rule.entity.ts
 * - backend/src/modules/commission/entities/commission-split.entity.ts
 * - backend/src/modules/commission/entities/commission-adjustment.entity.ts
 */

/** 参与方类型 */
export type CommissionPartyType =
    | 'creator'
    | 'platform'
    | 'agent'
    | 'mcn'
    | 'tax'
    | 'other';

/** 规则类型 */
export type CommissionRuleType = 'fixed' | 'tiered' | 'graduated';

/** 规则状态 */
export type CommissionRuleStatus = 'active' | 'inactive' | 'archived';

/** 分账状态 */
export type CommissionSplitStatus =
    | 'pending'
    | 'settled'
    | 'adjusted'
    | 'reversed';

/** 调整类型 */
export type AdjustmentType = 'increase' | 'decrease' | 'redistribute';

/** 调整状态 */
export type AdjustmentStatus =
    | 'pending'
    | 'approved'
    | 'rejected'
    | 'applied';

/** 参与方 */
export interface CommissionParty {
    partyType: CommissionPartyType;
    partyId: string;
    partyName: string;
    ratio: number;
    accountId?: string;
}

/** 阶梯区间 */
export interface TieredRange {
    minAmount: number;
    maxAmount: number | null;
    parties: CommissionParty[];
}

/** 分成规则 */
export interface CommissionRule {
    id: string;
    tenantId: string;
    ruleName: string;
    code: string;
    ruleType: CommissionRuleType;
    sourceIds: string[];
    parties: CommissionParty[];
    tieredRanges: TieredRange[];
    effectiveFrom: string;
    effectiveTo: string | null;
    status: CommissionRuleStatus;
    priority: number;
    remark: string | null;
    createdAt: string;
    updatedAt: string;
}

/** 分账明细 */
export interface CommissionSplit {
    id: string;
    tenantId: string;
    recordId: string;
    ruleId: string;
    partyType: CommissionPartyType;
    partyId: string;
    partyName: string;
    accountId: string | null;
    ratio: number;
    amount: number;
    status: CommissionSplitStatus;
    splitAt: string;
    settledAt: string | null;
    createdAt: string;
    updatedAt: string;
}

/** 调整记录 */
export interface CommissionAdjustment {
    id: string;
    tenantId: string;
    splitId: string;
    recordId: string;
    adjustmentType: AdjustmentType;
    deltaAmount: number;
    reason: string;
    applicantId: string;
    applicantName: string;
    approverId: string | null;
    approverName: string | null;
    approverRemark: string | null;
    approvedAt: string | null;
    status: AdjustmentStatus;
    appliedAt: string | null;
    createdAt: string;
    updatedAt: string;
}

/** 分账汇总 */
export interface CommissionSummaryItem {
    partyType: string;
    partyId: string;
    partyName: string;
    totalAmount: number;
    count: number;
}

/** 参与方类型标签映射 */
export const PARTY_TYPE_LABELS: Record<CommissionPartyType, string> = {
    creator: '创作者',
    platform: '平台',
    agent: '经纪人',
    mcn: 'MCN机构',
    tax: '税务',
    other: '其他',
};

/** 规则类型标签映射 */
export const RULE_TYPE_LABELS: Record<CommissionRuleType, string> = {
    fixed: '固定比例',
    tiered: '阶梯分成',
    graduated: '累进分成',
};

/** 分账状态标签映射 */
export const SPLIT_STATUS_LABELS: Record<CommissionSplitStatus, string> = {
    pending: '待结算',
    settled: '已结算',
    adjusted: '已调整',
    reversed: '已冲正',
};

/** 调整类型标签映射 */
export const ADJUSTMENT_TYPE_LABELS: Record<AdjustmentType, string> = {
    increase: '增加',
    decrease: '减少',
    redistribute: '重新分配',
};

/** 调整状态标签映射 */
export const ADJUSTMENT_STATUS_LABELS: Record<AdjustmentStatus, string> = {
    pending: '待审批',
    approved: '已批准',
    rejected: '已驳回',
    applied: '已应用',
};
