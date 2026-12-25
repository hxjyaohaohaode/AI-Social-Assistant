/**
 * 提现与对账前端类型定义。
 *
 * 与后端 withdrawal 模块实体保持一致。
 * 后端来源：
 * - backend/src/modules/withdrawal/entities/withdrawal-request.entity.ts
 * - backend/src/modules/withdrawal/entities/bank-account.entity.ts
 * - backend/src/modules/withdrawal/entities/reconciliation-record.entity.ts
 */

/** 提现申请状态（10 状态完整生命周期） */
export type WithdrawalStatus =
    | 'pending_review'
    | 'under_first_review'
    | 'pending_final_review'
    | 'under_final_review'
    | 'pending_payment'
    | 'paying'
    | 'paid'
    | 'rejected'
    | 'cancelled'
    | 'failed';

/** 银行账户状态 */
export type BankAccountStatus = 'active' | 'inactive' | 'pending_verification';

/** 银行账户类型 */
export type BankAccountType = 'personal' | 'corporate';

/** 对账状态 */
export type ReconciliationStatus =
    | 'pending'
    | 'matched'
    | 'unmatched'
    | 'duplicate'
    | 'abnormal';

/**
 * 银行账户信息。
 */
export interface BankAccount {
    id: string;
    tenantId: string;
    holderName: string;
    accountType: BankAccountType;
    bankName: string;
    bankCode: string | null;
    /** 卡号末四位（明文，便于展示） */
    lastFour: string;
    /** 关联的收益账户 ID（可选） */
    revenueAccountId: string | null;
    isDefault: boolean;
    status: BankAccountStatus;
    remark: string | null;
    createdAt: string;
    updatedAt: string;
}

/**
 * 提现申请记录。
 */
export interface WithdrawalRequest {
    id: string;
    tenantId: string;
    requestNumber: string;
    applicantId: string;
    applicantName: string;
    revenueAccountId: string;
    bankAccountId: string;
    /** 提现金额（人民币分） */
    amount: number;
    /** 手续费（人民币分） */
    fee: number;
    /** 实际到账金额（人民币分） */
    netAmount: number;
    status: WithdrawalStatus;
    applicantRemark: string | null;
    // ── 初审 ──
    firstReviewerId: string | null;
    firstReviewerName: string | null;
    firstReviewedAt: string | null;
    firstReviewRemark: string | null;
    // ── 复审 ──
    finalReviewerId: string | null;
    finalReviewerName: string | null;
    finalReviewedAt: string | null;
    finalReviewRemark: string | null;
    // ── 打款 ──
    cashierId: string | null;
    cashierName: string | null;
    paidAt: string | null;
    bankSerial: string | null;
    paymentRemark: string | null;
    rejectReason: string | null;
    createdAt: string;
    updatedAt: string;
}

/**
 * 银行对账记录。
 */
export interface ReconciliationRecord {
    id: string;
    tenantId: string;
    bankSerial: string;
    transactionDate: string;
    /** 交易金额（人民币分，正数表示支出，即打款成功） */
    amount: number;
    payeeName: string | null;
    payeeLastFour: string | null;
    withdrawalRequestId: string | null;
    status: ReconciliationStatus;
    remark: string | null;
    importBatch: string | null;
    createdAt: string;
    updatedAt: string;
}

/**
 * 提现申请列表查询参数。
 */
export interface WithdrawalListParams {
    status?: WithdrawalStatus;
    applicantId?: string;
    startDate?: string;
    endDate?: string;
    page?: number;
    limit?: number;
}

/**
 * 提现申请列表响应。
 */
export interface WithdrawalListResponse {
    items: WithdrawalRequest[];
    total: number;
}

/**
 * 对账记录列表查询参数。
 */
export interface ReconciliationListParams {
    status?: ReconciliationStatus;
    startDate?: string;
    endDate?: string;
    page?: number;
    limit?: number;
}

/**
 * 对账记录列表响应。
 */
export interface ReconciliationListResponse {
    items: ReconciliationRecord[];
    total: number;
}

/**
 * 提现状态标签映射。
 */
export const WITHDRAWAL_STATUS_LABELS: Record<WithdrawalStatus, string> = {
    pending_review: '待初审',
    under_first_review: '初审中',
    pending_final_review: '待复审',
    under_final_review: '复审中',
    pending_payment: '待打款',
    paying: '打款中',
    paid: '已打款',
    rejected: '已驳回',
    cancelled: '已撤销',
    failed: '打款失败',
};

/**
 * 银行账户状态标签映射。
 */
export const BANK_ACCOUNT_STATUS_LABELS: Record<BankAccountStatus, string> = {
    active: '启用',
    inactive: '停用',
    pending_verification: '待验证',
};

/**
 * 银行账户类型标签映射。
 */
export const BANK_ACCOUNT_TYPE_LABELS: Record<BankAccountType, string> = {
    personal: '个人',
    corporate: '对公',
};

/**
 * 对账状态标签映射。
 */
export const RECONCILIATION_STATUS_LABELS: Record<ReconciliationStatus, string> = {
    pending: '待对账',
    matched: '已匹配',
    unmatched: '未匹配',
    duplicate: '重复',
    abnormal: '异常',
};
