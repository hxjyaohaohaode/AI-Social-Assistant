/**
 * 法务合规深度模块（Task 58-62）前端类型定义。
 *
 * 与后端 legal 模块实体保持一致。
 * 后端来源：backend/src/modules/legal/entities/
 */

// ════════════ Task 58 合同全生命周期管理 ════════════

export type LegalContractStatus =
    | 'draft' | 'approving' | 'approved' | 'rejected'
    | 'signing' | 'effective' | 'expired' | 'terminated' | 'archived';

export type LegalContractType =
    | 'employment' | 'cooperation' | 'procurement' | 'sales'
    | 'nda' | 'service' | 'lease' | 'other';

export interface LegalContractParty {
    name: string;
    role: 'party_a' | 'party_b' | 'party_c' | 'witness' | 'other';
    contactPerson?: string;
    contactPhone?: string;
    contactEmail?: string;
    address?: string;
}

export interface LegalContract {
    id: string;
    tenantId: string;
    contractNumber: string;
    title: string;
    contractType: LegalContractType;
    templateId: string | null;
    parties: LegalContractParty[];
    amount: number;
    content: string;
    attachments: string[];
    status: LegalContractStatus;
    drafterId: string;
    drafterName: string;
    signedDate: string | null;
    effectiveDate: string | null;
    expiryDate: string | null;
    archivePath: string | null;
    archivedAt: string | null;
    remark: string | null;
    createdAt: string;
    updatedAt: string;
}

export type LegalContractTemplateStatus = 'active' | 'inactive' | 'archived';

export interface LegalContractTemplate {
    id: string;
    tenantId: string;
    templateName: string;
    templateType: LegalContractType;
    content: string;
    variables: unknown[];
    version: string;
    isDefault: boolean;
    status: LegalContractTemplateStatus;
    description: string | null;
    createdBy: string;
    createdByName: string;
    remark: string | null;
    createdAt: string;
    updatedAt: string;
}

export type ApprovalNodeStatus = 'pending' | 'approved' | 'rejected';

export interface ContractApproval {
    id: string;
    tenantId: string;
    contractId: string;
    order: number;
    nodeName: string;
    approverId: string;
    approverName: string;
    status: ApprovalNodeStatus;
    approveComment: string | null;
    rejectComment: string | null;
    approvedAt: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface ContractArchive {
    id: string;
    tenantId: string;
    contractId: string;
    contractNumber: string;
    contractTitle: string;
    archivePath: string;
    pdfPath: string | null;
    archivedBy: string;
    archivedByName: string;
    archivedAt: string;
    tags: string[];
    keywords: string | null;
    remark: string | null;
    createdAt: string;
    updatedAt: string;
}

// ════════════ Task 59 电子签章系统 ════════════

export type SealType = 'official' | 'finance' | 'contract' | 'legal' | 'hr' | 'other';
export type SealStatus = 'active' | 'disabled' | 'revoked';
export type SealUsageStatus = 'pending' | 'approved' | 'rejected' | 'used' | 'cancelled';
export type SignatureVerifyStatus = 'pending' | 'valid' | 'invalid' | 'expired';
export type CertificateStatus = 'active' | 'expired' | 'revoked' | 'pending';

export interface ElectronicSeal {
    id: string;
    tenantId: string;
    sealName: string;
    sealType: SealType;
    sealImage: string;
    status: SealStatus;
    usageCount: number;
    maxUsage: number;
    keeperId: string;
    keeperName: string;
    certificateId: string | null;
    activatedAt: string | null;
    revokedAt: string | null;
    remark: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface SealUsage {
    id: string;
    tenantId: string;
    sealId: string;
    applicantId: string;
    applicantName: string;
    usagePurpose: string;
    documentTitle: string;
    documentPath: string | null;
    copyCount: number;
    status: SealUsageStatus;
    approverId: string | null;
    approverName: string | null;
    approveComment: string | null;
    approvedAt: string | null;
    usedBy: string | null;
    usedAt: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface SignatureRecord {
    id: string;
    tenantId: string;
    sealId: string;
    documentTitle: string;
    documentPath: string;
    signerId: string;
    signerName: string;
    signerIp: string | null;
    signerUa: string | null;
    signatureImage: string | null;
    signatureHash: string | null;
    verifyStatus: SignatureVerifyStatus;
    verifiedAt: string | null;
    verifyRemark: string | null;
    certificateId: string | null;
    signedAt: string;
    createdAt: string;
    updatedAt: string;
}

export interface Certificate {
    id: string;
    tenantId: string;
    certificateName: string;
    cn: string;
    issuer: string;
    serialNumber: string;
    fingerprint: string | null;
    validFrom: string;
    validTo: string;
    status: CertificateStatus;
    keeperId: string;
    keeperName: string;
    filePath: string | null;
    remark: string | null;
    createdAt: string;
    updatedAt: string;
}

// ════════════ Task 60 知识产权管理 ════════════

export type IPAssetType =
    | 'patent' | 'trademark' | 'copyright' | 'domain' | 'trade_secret' | 'software';
export type IPAssetStatus = 'pending' | 'registered' | 'rejected' | 'expired' | 'disputed';
export type IPRegistrationStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn';
export type IPDisputeStatus = 'monitoring' | 'discovered' | 'processing' | 'resolved' | 'ignored';
export type IPLicenseStatus = 'pending' | 'active' | 'expired' | 'terminated';
export type IPLicenseType = 'exclusive' | 'sole' | 'ordinary';

export interface IPAsset {
    id: string;
    tenantId: string;
    assetName: string;
    ipType: IPAssetType;
    registrationNumber: string | null;
    ownerName: string;
    registrationDate: string | null;
    validFrom: string | null;
    validTo: string | null;
    status: IPAssetStatus;
    description: string | null;
    attachments: string[];
    ownerUserId: string | null;
    ownerUserName: string | null;
    remark: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface IPRegistration {
    id: string;
    tenantId: string;
    ipAssetId: string;
    applicationNumber: string;
    applicationType: string;
    applicationDate: string;
    agencyName: string | null;
    agencyFee: number;
    officialFee: number;
    status: IPRegistrationStatus;
    materials: string[];
    applicantId: string;
    applicantName: string;
    reviewComment: string | null;
    reviewedAt: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface IPDispute {
    id: string;
    tenantId: string;
    ipAssetId: string;
    monitorItem: string;
    infringerName: string | null;
    infringeUrl: string | null;
    infringeDescription: string | null;
    discoveredAt: string | null;
    status: IPDisputeStatus;
    handlingMethod: string | null;
    handlingRemark: string | null;
    evidenceUrls: string[];
    handlerId: string | null;
    handlerName: string | null;
    resolvedAt: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface IPLicense {
    id: string;
    tenantId: string;
    ipAssetId: string;
    licensorName: string;
    licenseeName: string;
    licenseType: IPLicenseType;
    licenseScope: string;
    validFrom: string;
    validTo: string;
    licenseFee: number;
    status: IPLicenseStatus;
    contractId: string | null;
    remark: string | null;
    createdAt: string;
    updatedAt: string;
}

// ════════════ Task 61 法律风险管理 ════════════

export type LegalRiskLevel = 'high' | 'medium' | 'low';
export type LegalRiskType =
    | 'contract' | 'compliance' | 'ip' | 'labor' | 'tax' | 'data' | 'other';
export type LegalRiskStatus =
    | 'identified' | 'assessing' | 'mitigating' | 'resolved' | 'accepted';
export type RiskMitigationStatus =
    | 'planned' | 'in_progress' | 'completed' | 'cancelled';
export type ComplianceCheckStatus =
    | 'pending' | 'in_progress' | 'passed' | 'failed' | 'rectifying';

export interface LegalRisk {
    id: string;
    tenantId: string;
    riskName: string;
    riskType: LegalRiskType;
    level: LegalRiskLevel;
    riskDescription: string;
    probability: number;
    impact: number;
    status: LegalRiskStatus;
    ownerId: string;
    ownerName: string;
    identifierId: string;
    identifierName: string;
    identifiedAt: string;
    resolvedAt: string | null;
    remark: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface RiskAssessment {
    id: string;
    tenantId: string;
    riskId: string;
    assessorId: string;
    assessorName: string;
    probability: number;
    impact: number;
    score: number;
    mitigationStrategy: string;
    assessmentConclusion: string;
    assessedAt: string;
    createdAt: string;
    updatedAt: string;
}

export interface RiskMitigation {
    id: string;
    tenantId: string;
    riskId: string;
    actionName: string;
    actionPlan: string;
    expectedEffect: string | null;
    status: RiskMitigationStatus;
    ownerId: string;
    ownerName: string;
    dueDate: string | null;
    completedAt: string | null;
    completionRemark: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface ComplianceCheck {
    id: string;
    tenantId: string;
    checkItem: string;
    regulationName: string;
    regulationClause: string | null;
    checkDescription: string | null;
    status: ComplianceCheckStatus;
    checkResult: string | null;
    issueDescription: string | null;
    rectificationPlan: string | null;
    dueDate: string | null;
    checkerId: string;
    checkerName: string;
    checkedAt: string | null;
    createdAt: string;
    updatedAt: string;
}

// ════════════ Task 62 纠纷管理 ════════════

export type LegalDisputeType =
    | 'contract' | 'labor' | 'ip' | 'debt' | 'tort' | 'consumer' | 'other';
export type LegalDisputeStatus =
    | 'filed' | 'investigating' | 'negotiating' | 'litigating' | 'resolved' | 'closed';
export type DisputeDocumentType =
    | 'contract' | 'receipt' | 'photo' | 'video' | 'audio' | 'email' | 'chat' | 'other';
export type DisputeDocumentStatus = 'pending' | 'verified' | 'rejected' | 'submitted';
export type DisputeResolutionType =
    | 'negotiation' | 'mediation' | 'arbitration' | 'litigation' | 'other';

export interface LegalDispute {
    id: string;
    tenantId: string;
    disputeNumber: string;
    title: string;
    disputeType: LegalDisputeType;
    opponentName: string;
    opponentContact: string | null;
    amount: number;
    disputeDescription: string;
    status: LegalDisputeStatus;
    handlerId: string;
    handlerName: string;
    filedAt: string;
    resolvedAt: string | null;
    resolutionSummary: string | null;
    contractId: string | null;
    remark: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface DisputeEvent {
    id: string;
    tenantId: string;
    disputeId: string;
    eventTitle: string;
    eventType: string;
    eventDescription: string;
    handlerId: string;
    handlerName: string;
    happenedAt: string;
    createdAt: string;
    updatedAt: string;
}

export interface DisputeDocument {
    id: string;
    tenantId: string;
    disputeId: string;
    documentName: string;
    documentType: DisputeDocumentType;
    filePath: string;
    fileSize: number;
    fileHash: string | null;
    description: string | null;
    status: DisputeDocumentStatus;
    submitterId: string;
    submitterName: string;
    submittedAt: string;
    verifierName: string | null;
    verifiedAt: string | null;
    verifyRemark: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface DisputeResolution {
    id: string;
    tenantId: string;
    disputeId: string;
    resolutionType: DisputeResolutionType;
    resolutionTitle: string;
    resolutionDescription: string;
    resolutionResult: string | null;
    handlerId: string;
    handlerName: string;
    handledAt: string;
    resolutionAmount: number;
    remark: string | null;
    createdAt: string;
    updatedAt: string;
}
