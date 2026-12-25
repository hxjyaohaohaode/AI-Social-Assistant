/**
 * 数据中台标签映射常量（中文显示 + Tag 颜色）。
 *
 * 设计意图：遵循《界面设计规范.md》第二章「色彩系统」灰度调和原则，
 * 所有颜色采用柔和色调，避免纯硬色。
 *
 * 依赖：各子模块的类型定义（asset/lineage/quality/master-data/governance）。
 *
 * 信息时效：截至 2026-07-17
 */

import type {
    AssetType,
    AssetStatus,
    AssetAccessType,
    AssetAccessResult,
} from './asset';
import type {
    LineageSource,
    LineageNodeType,
    LineageEdgeType,
    LineageDirection,
} from './lineage';
import type {
    QualityRuleType,
    QualitySeverity,
    QualityCheckStatus,
    QualityIssueStatus,
} from './quality';
import type {
    MasterDataType,
    MasterDataStatus,
    VersionStatus,
    MappingTransformType,
} from './master-data';
import type {
    GovernancePolicyType,
    GovernancePolicyStatus,
    GovernanceMetricType,
    AuditOperationType,
    AuditResult,
} from './governance';

// ─── 资产相关标签 ───

/** 资产类型标签 */
export const ASSET_TYPE_LABELS: Record<AssetType, string> = {
    table: '数据表',
    view: '视图',
    api: 'API 接口',
    file: '文件',
    stream: '数据流',
    model: '模型',
    dashboard: '看板',
};

/** 资产类型颜色（Ant Tag color） */
export const ASSET_TYPE_COLORS: Record<AssetType, string> = {
    table: 'blue',
    view: 'cyan',
    api: 'geekblue',
    file: 'orange',
    stream: 'purple',
    model: 'magenta',
    dashboard: 'green',
};

/** 资产状态标签 */
export const ASSET_STATUS_LABELS: Record<AssetStatus, string> = {
    draft: '草稿',
    published: '已发布',
    deprecated: '已废弃',
    archived: '已归档',
};

/** 资产状态颜色 */
export const ASSET_STATUS_COLORS: Record<AssetStatus, string> = {
    draft: 'default',
    published: 'success',
    deprecated: 'warning',
    archived: 'default',
};

/** 资产访问类型标签 */
export const ASSET_ACCESS_TYPE_LABELS: Record<AssetAccessType, string> = {
    view: '查看',
    query: '查询',
    export: '导出',
    modify: '修改',
    admin: '管理',
};

/** 资产访问结果标签 */
export const ASSET_ACCESS_RESULT_LABELS: Record<AssetAccessResult, string> = {
    success: '成功',
    denied: '拒绝',
    error: '异常',
};

/** 资产访问结果颜色 */
export const ASSET_ACCESS_RESULT_COLORS: Record<AssetAccessResult, string> = {
    success: 'success',
    denied: 'warning',
    error: 'error',
};

// ─── 血缘相关标签 ───

/** 血缘采集方式标签 */
export const LINEAGE_SOURCE_LABELS: Record<LineageSource, string> = {
    manual: '手动维护',
    auto: '自动采集',
    inferred: '推断',
};

/** 血缘节点类型标签 */
export const LINEAGE_NODE_TYPE_LABELS: Record<LineageNodeType, string> = {
    source: '数据源',
    transform: '转换节点',
    sink: '数据汇',
    branch: '分支节点',
};

/** 血缘节点类型颜色 */
export const LINEAGE_NODE_TYPE_COLORS: Record<LineageNodeType, string> = {
    source: 'green',
    transform: 'blue',
    sink: 'orange',
    branch: 'purple',
};

/** 血缘边类型标签 */
export const LINEAGE_EDGE_TYPE_LABELS: Record<LineageEdgeType, string> = {
    direct: '直接依赖',
    conditional: '条件依赖',
    broadcast: '广播',
    aggregate: '聚合',
};

/** 血缘分析方向标签 */
export const LINEAGE_DIRECTION_LABELS: Record<LineageDirection, string> = {
    upstream: '上游',
    downstream: '下游',
    both: '双向',
};

// ─── 质量相关标签 ───

/** 质量规则类型标签 */
export const QUALITY_RULE_TYPE_LABELS: Record<QualityRuleType, string> = {
    completeness: '完整性',
    accuracy: '准确性',
    consistency: '一致性',
    timeliness: '时效性',
    uniqueness: '唯一性',
    validity: '有效性',
};

/** 质量严重程度标签 */
export const QUALITY_SEVERITY_LABELS: Record<QualitySeverity, string> = {
    info: '提示',
    warning: '警告',
    error: '错误',
    critical: '严重',
};

/** 质量严重程度颜色 */
export const QUALITY_SEVERITY_COLORS: Record<QualitySeverity, string> = {
    info: 'default',
    warning: 'warning',
    error: 'error',
    critical: 'error',
};

/** 质量检查状态标签 */
export const QUALITY_CHECK_STATUS_LABELS: Record<QualityCheckStatus, string> = {
    passed: '通过',
    failed: '失败',
    error: '异常',
    skipped: '跳过',
};

/** 质量检查状态颜色 */
export const QUALITY_CHECK_STATUS_COLORS: Record<QualityCheckStatus, string> = {
    passed: 'success',
    failed: 'error',
    error: 'error',
    skipped: 'default',
};

/** 质量问题状态标签 */
export const QUALITY_ISSUE_STATUS_LABELS: Record<QualityIssueStatus, string> = {
    open: '待处理',
    in_progress: '处理中',
    resolved: '已解决',
    closed: '已关闭',
    ignored: '已忽略',
};

/** 质量问题状态颜色 */
export const QUALITY_ISSUE_STATUS_COLORS: Record<QualityIssueStatus, string> = {
    open: 'error',
    in_progress: 'processing',
    resolved: 'success',
    closed: 'default',
    ignored: 'warning',
};

// ─── 主数据相关标签 ───

/** 主数据类型标签 */
export const MASTER_DATA_TYPE_LABELS: Record<MasterDataType, string> = {
    customer: '客户',
    product: '产品',
    supplier: '供应商',
    employee: '员工',
    organization: '组织',
    account: '账户',
    location: '地理位置',
    material: '物料',
    custom: '自定义',
};

/** 主数据状态标签 */
export const MASTER_DATA_STATUS_LABELS: Record<MasterDataStatus, string> = {
    draft: '草稿',
    active: '启用',
    inactive: '停用',
    archived: '归档',
};

/** 主数据状态颜色 */
export const MASTER_DATA_STATUS_COLORS: Record<MasterDataStatus, string> = {
    draft: 'default',
    active: 'success',
    inactive: 'warning',
    archived: 'default',
};

/** 版本状态标签 */
export const VERSION_STATUS_LABELS: Record<VersionStatus, string> = {
    draft: '草稿',
    published: '已发布',
    deprecated: '已弃用',
};

/** 版本状态颜色 */
export const VERSION_STATUS_COLORS: Record<VersionStatus, string> = {
    draft: 'default',
    published: 'success',
    deprecated: 'warning',
};

/** 映射转换类型标签 */
export const MAPPING_TRANSFORM_TYPE_LABELS: Record<MappingTransformType, string> = {
    direct: '直接映射',
    transform: '转换映射',
    lookup: '查找映射',
    constant: '常量映射',
    composite: '组合映射',
};

// ─── 治理相关标签 ───

/** 治理策略类型标签 */
export const GOVERNANCE_POLICY_TYPE_LABELS: Record<GovernancePolicyType, string> = {
    data_quality: '数据质量',
    data_security: '数据安全',
    data_privacy: '数据隐私',
    data_retention: '数据保留',
    data_access: '数据访问',
    data_classification: '数据分类',
    data_lifecycle: '数据生命周期',
};

/** 治理策略状态标签 */
export const GOVERNANCE_POLICY_STATUS_LABELS: Record<GovernancePolicyStatus, string> = {
    draft: '草稿',
    active: '生效中',
    suspended: '暂停',
    archived: '归档',
};

/** 治理策略状态颜色 */
export const GOVERNANCE_POLICY_STATUS_COLORS: Record<GovernancePolicyStatus, string> = {
    draft: 'default',
    active: 'success',
    suspended: 'warning',
    archived: 'default',
};

/** 治理指标类型标签 */
export const GOVERNANCE_METRIC_TYPE_LABELS: Record<GovernanceMetricType, string> = {
    maturity: '治理成熟度',
    coverage: '策略覆盖率',
    compliance: '合规率',
    audit_pass_rate: '审计通过率',
    issue_resolution: '问题解决率',
    data_quality: '数据质量',
};

/** 审计操作类型标签 */
export const AUDIT_OPERATION_LABELS: Record<AuditOperationType, string> = {
    create: '创建',
    update: '更新',
    delete: '删除',
    publish: '发布',
    access: '访问',
    export: '导出',
    approve: '审批',
    reject: '拒绝',
};

/** 审计结果标签 */
export const AUDIT_RESULT_LABELS: Record<AuditResult, string> = {
    success: '成功',
    failure: '失败',
    denied: '拒绝',
};

/** 审计结果颜色 */
export const AUDIT_RESULT_COLORS: Record<AuditResult, string> = {
    success: 'success',
    failure: 'error',
    denied: 'warning',
};
