/**
 * 发票管理前端类型定义。
 *
 * 与后端 invoice 模块实体保持一致。
 * 后端来源：
 * - backend/src/modules/invoice/entities/invoice-template.entity.ts
 * - backend/src/modules/invoice/entities/invoice-request.entity.ts
 * - backend/src/modules/invoice/entities/invoice-record.entity.ts
 */

/** 发票类型 */
export type InvoiceType = 'electronic' | 'paper';

/** 发票种类（增值税发票类型） */
export type InvoiceCategory =
    | 'special'
    | 'general'
    | 'electronic_special'
    | 'electronic_general';

/** 发票模板状态 */
export type InvoiceTemplateStatus = 'active' | 'inactive';

/** 发票申请状态（10 状态完整生命周期） */
export type InvoiceRequestStatus =
    | 'pending_review'
    | 'under_review'
    | 'approved'
    | 'rejected'
    | 'issuing'
    | 'issued'
    | 'mailing'
    | 'delivered'
    | 'archived'
    | 'voided';

/** 发票归档状态 */
export type InvoiceRecordStatus = 'archived' | 'revoked' | 'destroyed';

/** 发票归档形式 */
export type InvoiceArchiveForm = 'electronic' | 'paper_scan' | 'both';

/** 发票方向（用于税务报表区分销项/进项） */
export type InvoiceDirection = 'output' | 'input';

/**
 * 发票明细项结构。
 */
export interface InvoiceLineItem {
    /** 商品/服务名称 */
    name: string;
    /** 规格 */
    specification?: string;
    /** 单位 */
    unit?: string;
    /** 数量 */
    quantity: number;
    /** 单价（人民币分） */
    unitPrice: number;
    /** 金额（人民币分，= 数量 × 单价） */
    amount: number;
    /** 税率（百分比，如 13 表示 13%） */
    taxRate: number;
    /** 税额（人民币分） */
    taxAmount: number;
}

/**
 * 发票模板信息。
 */
export interface InvoiceTemplate {
    id: string;
    tenantId: string;
    templateName: string;
    title: string;
    taxNumber: string;
    address: string | null;
    phone: string | null;
    bankName: string | null;
    bankAccount: string | null;
    defaultType: InvoiceType;
    defaultCategory: InvoiceCategory;
    isDefault: boolean;
    status: InvoiceTemplateStatus;
    remark: string | null;
    createdAt: string;
    updatedAt: string;
}

/**
 * 发票申请记录。
 */
export interface InvoiceRequest {
    id: string;
    tenantId: string;
    requestNumber: string;
    applicantId: string;
    applicantName: string;
    templateId: string | null;
    invoiceType: InvoiceType;
    invoiceCategory: InvoiceCategory;
    buyerTitle: string;
    buyerTaxNumber: string;
    buyerAddress: string | null;
    buyerPhone: string | null;
    buyerBankName: string | null;
    buyerBankAccount: string | null;
    lineItems: InvoiceLineItem[];
    /** 不含税金额（人民币分） */
    amountExcludingTax: number;
    /** 税额（人民币分） */
    taxAmount: number;
    /** 价税合计（人民币分） */
    totalAmount: number;
    status: InvoiceRequestStatus;
    resourceType: string | null;
    resourceId: string | null;
    // ── 审核 ──
    reviewerId: string | null;
    reviewerName: string | null;
    reviewedAt: string | null;
    reviewRemark: string | null;
    // ── 开具 ──
    invoiceCode: string | null;
    invoiceNumber: string | null;
    issuedDate: string | null;
    pdfUrl: string | null;
    archivePath: string | null;
    // ── 邮寄 ──
    shippingAddress: string | null;
    shippingRecipient: string | null;
    shippingPhone: string | null;
    trackingNumber: string | null;
    shippedAt: string | null;
    deliveredAt: string | null;
    remark: string | null;
    createdAt: string;
    updatedAt: string;
}

/**
 * 发票归档记录。
 */
export interface InvoiceRecord {
    id: string;
    tenantId: string;
    requestId: string | null;
    invoiceCode: string;
    invoiceNumber: string;
    direction: InvoiceDirection;
    invoiceType: InvoiceType;
    invoiceCategory: InvoiceCategory;
    sellerTitle: string;
    sellerTaxNumber: string;
    buyerTitle: string;
    buyerTaxNumber: string;
    issuedDate: string;
    amountExcludingTax: number;
    taxAmount: number;
    totalAmount: number;
    archiveForm: InvoiceArchiveForm;
    pdfPath: string | null;
    scanPath: string | null;
    archivePath: string;
    archivedBy: string;
    archivedByName: string;
    archivedAt: string;
    status: InvoiceRecordStatus;
    actionRemark: string | null;
    actionAt: string | null;
    actionBy: string | null;
    remark: string | null;
    createdAt: string;
    updatedAt: string;
}

/**
 * 税务报表汇总项。
 */
export interface TaxReportSummary {
    /** 发票方向 */
    direction: InvoiceDirection;
    /** 发票总数 */
    count: number;
    /** 不含税金额合计（人民币分） */
    amountExcludingTax: number;
    /** 税额合计（人民币分） */
    taxAmount: number;
    /** 价税合计（人民币分） */
    totalAmount: number;
    /** 按发票种类的细分 */
    byCategory: Record<InvoiceCategory, {
        count: number;
        totalAmount: number;
    }>;
}

/**
 * 税务申报数据。
 */
export interface TaxFiling {
    /** 申报期起始日期 */
    periodStart: string;
    /** 申报期结束日期 */
    periodEnd: string;
    /** 销项发票汇总 */
    outputSummary: TaxReportSummary;
    /** 进项发票汇总 */
    inputSummary: TaxReportSummary;
    /** 应纳税额（销项税额 - 进项税额，人民币分） */
    taxableAmount: number;
}

/**
 * 发票申请列表查询参数。
 */
export interface InvoiceRequestListParams {
    status?: InvoiceRequestStatus;
    invoiceCategory?: InvoiceCategory;
    startDate?: string;
    endDate?: string;
    page?: number;
    limit?: number;
}

/**
 * 发票申请列表响应。
 */
export interface InvoiceRequestListResponse {
    items: InvoiceRequest[];
    total: number;
}

/**
 * 发票归档列表查询参数。
 */
export interface InvoiceRecordListParams {
    direction?: InvoiceDirection;
    status?: InvoiceRecordStatus;
    startDate?: string;
    endDate?: string;
    page?: number;
    limit?: number;
}

/**
 * 发票归档列表响应。
 */
export interface InvoiceRecordListResponse {
    items: InvoiceRecord[];
    total: number;
}

/**
 * 发票类型标签映射。
 */
export const INVOICE_TYPE_LABELS: Record<InvoiceType, string> = {
    electronic: '电子发票',
    paper: '纸质发票',
};

/**
 * 发票种类标签映射。
 */
export const INVOICE_CATEGORY_LABELS: Record<InvoiceCategory, string> = {
    special: '增值税专用发票',
    general: '增值税普通发票',
    electronic_special: '电子专票',
    electronic_general: '电子普票',
};

/**
 * 发票模板状态标签映射。
 */
export const INVOICE_TEMPLATE_STATUS_LABELS: Record<InvoiceTemplateStatus, string> = {
    active: '启用',
    inactive: '停用',
};

/**
 * 发票申请状态标签映射。
 */
export const INVOICE_REQUEST_STATUS_LABELS: Record<InvoiceRequestStatus, string> = {
    pending_review: '待审核',
    under_review: '审核中',
    approved: '已审核通过',
    rejected: '已驳回',
    issuing: '开具中',
    issued: '已开具',
    mailing: '邮寄中',
    delivered: '已送达',
    archived: '已归档',
    voided: '已作废',
};

/**
 * 发票归档状态标签映射。
 */
export const INVOICE_RECORD_STATUS_LABELS: Record<InvoiceRecordStatus, string> = {
    archived: '已归档',
    revoked: '已冲红',
    destroyed: '已销毁',
};

/**
 * 发票归档形式标签映射。
 */
export const INVOICE_ARCHIVE_FORM_LABELS: Record<InvoiceArchiveForm, string> = {
    electronic: '电子档案',
    paper_scan: '纸质扫描',
    both: '电子 + 纸质',
};

/**
 * 发票方向标签映射。
 */
export const INVOICE_DIRECTION_LABELS: Record<InvoiceDirection, string> = {
    output: '销项发票',
    input: '进项发票',
};
