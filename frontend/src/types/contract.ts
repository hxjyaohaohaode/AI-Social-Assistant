/**
 * 合同电子签署前端类型定义。
 *
 * 与后端 contract 模块实体保持一致。
 * 后端来源：
 * - backend/src/modules/contract/entities/contract-template.entity.ts
 * - backend/src/modules/contract/entities/contract.entity.ts
 * - backend/src/modules/contract/entities/signature.entity.ts
 * - backend/src/modules/contract/entities/audit-trail.entity.ts
 */

/** 合同模板类型（8 种业务类型） */
export type ContractTemplateType =
    | 'employment'
    | 'cooperation'
    | 'procurement'
    | 'sales'
    | 'nda'
    | 'service'
    | 'lease'
    | 'other';

/** 合同模板状态 */
export type ContractTemplateStatus = 'active' | 'inactive' | 'archived';

/** 合同状态（10 状态完整生命周期） */
export type ContractStatus =
    | 'draft'
    | 'reviewing'
    | 'pending_signature'
    | 'signing'
    | 'signed'
    | 'effective'
    | 'expired'
    | 'terminated'
    | 'voided'
    | 'archived';

/** 签署方角色 */
export type SignerRole = 'party_a' | 'party_b' | 'party_c' | 'witness' | 'legal' | 'other';

/** 签署方式 */
export type SignMethod = 'electronic' | 'handwritten' | 'seal' | 'face';

/** 签署状态 */
export type SignatureStatus = 'pending' | 'signed' | 'rejected' | 'expired';

/** 审计操作类型（18 种） */
export type AuditAction =
    | 'create'
    | 'edit'
    | 'submit_review'
    | 'approve_review'
    | 'reject_review'
    | 'send_sign'
    | 'sign'
    | 'reject_sign'
    | 'revoke_sign'
    | 'complete_sign'
    | 'evidence'
    | 'effective'
    | 'expire'
    | 'terminate'
    | 'void'
    | 'archive'
    | 'export'
    | 'download';

/** 参与方类型 */
export type ContractPartyType = 'enterprise' | 'individual';

/**
 * 模板变量定义。
 */
export interface TemplateVariable {
    /** 变量名（如 party_a / amount / start_date） */
    name: string;
    /** 显示标签（如「甲方名称」） */
    label: string;
    /** 变量类型 */
    type: 'string' | 'number' | 'date' | 'text' | 'select';
    /** 是否必填 */
    required: boolean;
    /** 默认值 */
    defaultValue?: string;
    /** select 类型的可选项 */
    options?: string[];
    /** 占位符提示 */
    placeholder?: string;
}

/**
 * 签署方信息。
 */
export interface ContractParty {
    /** 参与方角色（party_a/party_b/witness/legal/other） */
    role: string;
    /** 参与方名称（企业或个人名） */
    name: string;
    /** 参与方类型 */
    type: ContractPartyType;
    /** 证件号（统一社会信用代码 / 身份证号） */
    identityNumber?: string;
    /** 联系人 */
    contactPerson?: string;
    /** 联系电话 */
    contactPhone?: string;
    /** 联系邮箱 */
    contactEmail?: string;
    /** 联系地址 */
    address?: string;
    /** 关联的用户 ID（系统内用户） */
    userId?: string;
}

/**
 * 签署位置。
 */
export interface SignPosition {
    page: number;
    x: number;
    y: number;
    width?: number;
    height?: number;
}

/**
 * 合同模板信息。
 */
export interface ContractTemplate {
    id: string;
    tenantId: string;
    templateName: string;
    templateType: ContractTemplateType;
    /** 模板内容（含 {{variable}} 占位符的 HTML/Markdown） */
    content: string;
    variables: TemplateVariable[];
    version: string;
    isDefault: boolean;
    status: ContractTemplateStatus;
    description: string | null;
    createdBy: string;
    createdByName: string;
    remark: string | null;
    createdAt: string;
    updatedAt: string;
}

/**
 * 合同记录。
 */
export interface Contract {
    id: string;
    tenantId: string;
    contractNumber: string;
    title: string;
    contractType: ContractTemplateType;
    templateId: string | null;
    templateVersion: string | null;
    content: string;
    variables: Record<string, string>;
    parties: ContractParty[];
    status: ContractStatus;
    drafterId: string;
    drafterName: string;
    reviewerId: string | null;
    reviewerName: string | null;
    reviewedAt: string | null;
    reviewRemark: string | null;
    effectiveDate: string | null;
    expiryDate: string | null;
    signedAt: string | null;
    effectiveAt: string | null;
    terminatedAt: string | null;
    terminateReason: string | null;
    resourceType: string | null;
    resourceId: string | null;
    // ── 存证 ──
    evidenceHash: string | null;
    evidenceTxHash: string | null;
    evidencePlatform: string | null;
    evidenceAt: string | null;
    // ── 归档 ──
    pdfPath: string | null;
    archivePath: string | null;
    archivedAt: string | null;
    remark: string | null;
    createdAt: string;
    updatedAt: string;
}

/**
 * 签署记录。
 */
export interface Signature {
    id: string;
    tenantId: string;
    contractId: string;
    signerRole: SignerRole;
    signerName: string;
    signerId: string | null;
    signerType: ContractPartyType;
    identityNumber: string | null;
    contactEmail: string | null;
    contactPhone: string | null;
    signMethod: SignMethod;
    status: SignatureStatus;
    certificateCn: string | null;
    certificateSerial: string | null;
    certificateIssuer: string | null;
    signHash: string | null;
    signatureImage: string | null;
    sealImage: string | null;
    signedAt: string | null;
    rejectReason: string | null;
    ipAddress: string | null;
    userAgent: string | null;
    signPosition: SignPosition | null;
    remark: string | null;
    createdAt: string;
    updatedAt: string;
}

/**
 * 审计日志记录。
 */
export interface AuditTrail {
    id: string;
    tenantId: string;
    contractId: string;
    action: AuditAction;
    fromStatus: string | null;
    toStatus: string | null;
    operatorId: string;
    operatorName: string;
    operatorRole: string | null;
    detail: Record<string, unknown>;
    ipAddress: string | null;
    userAgent: string | null;
    remark: string | null;
    createdAt: string;
}

/**
 * 合同列表查询参数。
 */
export interface ContractListParams {
    status?: ContractStatus;
    contractType?: ContractTemplateType;
    keyword?: string;
    startDate?: string;
    endDate?: string;
    page?: number;
    limit?: number;
}

/**
 * 合同列表响应。
 */
export interface ContractListResponse {
    items: Contract[];
    total: number;
}

/**
 * 签署记录列表查询参数。
 */
export interface SignatureListParams {
    contractId?: string;
    status?: SignatureStatus;
    signerRole?: SignerRole;
    page?: number;
    limit?: number;
}

/**
 * 签署记录列表响应。
 */
export interface SignatureListResponse {
    items: Signature[];
    total: number;
}

/**
 * 审计日志列表查询参数。
 */
export interface AuditTrailListParams {
    contractId?: string;
    action?: AuditAction;
    operatorId?: string;
    startDate?: string;
    endDate?: string;
    page?: number;
    limit?: number;
}

/**
 * 审计日志列表响应。
 */
export interface AuditTrailListResponse {
    items: AuditTrail[];
    total: number;
}

/**
 * 合同模板类型标签映射。
 */
export const CONTRACT_TEMPLATE_TYPE_LABELS: Record<ContractTemplateType, string> = {
    employment: '劳动合同',
    cooperation: '合作协议',
    procurement: '采购合同',
    sales: '销售合同',
    nda: '保密协议',
    service: '服务合同',
    lease: '租赁合同',
    other: '其他',
};

/**
 * 合同模板状态标签映射。
 */
export const CONTRACT_TEMPLATE_STATUS_LABELS: Record<ContractTemplateStatus, string> = {
    active: '启用',
    inactive: '停用',
    archived: '已归档',
};

/**
 * 合同状态标签映射。
 */
export const CONTRACT_STATUS_LABELS: Record<ContractStatus, string> = {
    draft: '草稿',
    reviewing: '审核中',
    pending_signature: '待签署',
    signing: '签署中',
    signed: '已签署',
    effective: '已生效',
    expired: '已到期',
    terminated: '已终止',
    voided: '已作废',
    archived: '已归档',
};

/**
 * 签署方角色标签映射。
 */
export const SIGNER_ROLE_LABELS: Record<SignerRole, string> = {
    party_a: '甲方',
    party_b: '乙方',
    party_c: '丙方',
    witness: '见证方',
    legal: '法务审核',
    other: '其他',
};

/**
 * 签署方式标签映射。
 */
export const SIGN_METHOD_LABELS: Record<SignMethod, string> = {
    electronic: '电子签名',
    handwritten: '手写签名',
    seal: '电子印章',
    face: '人脸识别',
};

/**
 * 签署状态标签映射。
 */
export const SIGNATURE_STATUS_LABELS: Record<SignatureStatus, string> = {
    pending: '待签署',
    signed: '已签署',
    rejected: '已拒绝',
    expired: '已过期',
};

/**
 * 审计操作类型标签映射。
 */
export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
    create: '创建合同',
    edit: '编辑合同',
    submit_review: '提交审核',
    approve_review: '审核通过',
    reject_review: '审核驳回',
    send_sign: '发起签署',
    sign: '签署',
    reject_sign: '拒绝签署',
    revoke_sign: '撤回签署',
    complete_sign: '签署完成',
    evidence: '存证',
    effective: '合同生效',
    expire: '合同到期',
    terminate: '终止合同',
    void: '作废合同',
    archive: '归档合同',
    export: '导出合同',
    download: '下载合同',
};
