/**
 * 舆情预警系统类型定义（V4 P4 Task 24）。
 *
 * 与后端实体保持一致：
 * - backend/src/modules/sentiment/entities/alert-rule.entity.ts
 * - backend/src/modules/sentiment/entities/alert.entity.ts
 *
 * 信息时效：截至 2026-07-15
 */

/** 预警规则类型 */
export type AlertRuleType = 'negative' | 'surge' | 'trend' | 'keyword';

/** 预警级别 */
export type AlertSeverity = 'normal' | 'important' | 'urgent';

/** 预警状态 */
export type AlertStatus =
    | 'pending'
    | 'confirmed'
    | 'assigned'
    | 'processing'
    | 'resolved'
    | 'closed';

/** 预警通道类型 */
export type AlertChannelType = 'wecom' | 'email' | 'sms' | 'phone' | 'in_app';

/** 预警处理动作 */
export type AlertProcessAction = 'confirm' | 'assign' | 'resolve' | 'close';

/** 预警规则条件 */
export interface AlertRuleCondition {
    threshold?: number;
    windowMinutes?: number;
    minHotness?: number;
    minConfidence?: number;
    sensitiveWords?: string[];
    platforms?: string[];
    kolOnly?: boolean;
}

/** 预警通道配置 */
export interface AlertChannelConfig {
    webhookUrl?: string;
    recipients?: string[];
    phones?: string[];
    phone?: string;
    userIds?: string[];
    templateId?: string;
}

/** 预警处理记录 */
export interface AlertResolution {
    action: string;
    summary: string;
    lessons: string;
    followUps: string[];
    durationMinutes: number;
}

/** 预警规则 */
export interface AlertRuleInfo {
    id: string;
    tenantId: string;
    name: string;
    type: AlertRuleType;
    conditions: AlertRuleCondition;
    severity: AlertSeverity;
    channelIds: string[];
    isActive: boolean;
    cooldownMinutes: number;
    responseSlaMinutes: number;
    description: string | null;
    createdAt: string;
    updatedAt: string;
}

/** 预警通道 */
export interface AlertChannelInfo {
    id: string;
    tenantId: string;
    name: string;
    type: AlertChannelType;
    config: AlertChannelConfig;
    isActive: boolean;
    description: string | null;
    createdAt: string;
    updatedAt: string;
}

/** 预警 */
export interface AlertInfo {
    id: string;
    tenantId: string;
    ruleId: string;
    mentionId: string | null;
    severity: AlertSeverity;
    title: string;
    description: string;
    status: AlertStatus;
    triggeredAt: string;
    confirmedAt: string | null;
    confirmedBy: string | null;
    assignedTo: string | null;
    assignedAt: string | null;
    resolvedAt: string | null;
    closedAt: string | null;
    resolution: AlertResolution | null;
    notificationStatus: Record<string, boolean>;
    createdAt: string;
    updatedAt: string;
    rule?: AlertRuleInfo;
}

/** 预警统计 */
export interface AlertStats {
    pending: number;
    confirmed: number;
    assigned: number;
    processing: number;
    resolved: number;
    closed: number;
    urgent: number;
    important: number;
    normal: number;
    total: number;
}

/** 创建预警规则请求 */
export interface CreateAlertRuleRequest {
    name: string;
    type: AlertRuleType;
    conditions: AlertRuleCondition;
    severity?: AlertSeverity;
    channelIds?: string[];
    isActive?: boolean;
    cooldownMinutes?: number;
    responseSlaMinutes?: number;
    description?: string;
}

/** 更新预警规则请求 */
export type UpdateAlertRuleRequest = Partial<CreateAlertRuleRequest>;

/** 创建预警通道请求 */
export interface CreateAlertChannelRequest {
    name: string;
    type: AlertChannelType;
    config: AlertChannelConfig;
    isActive?: boolean;
    description?: string;
}

/** 更新预警通道请求 */
export type UpdateAlertChannelRequest = Partial<CreateAlertChannelRequest>;

/** 处理预警请求 */
export interface ProcessAlertRequest {
    action: AlertProcessAction;
    assigneeId?: string;
    resolution?: AlertResolution;
}

/** 预警查询参数 */
export interface QueryAlertsParams {
    status?: AlertStatus;
    severity?: AlertSeverity;
    ruleId?: string;
    startDate?: string;
    endDate?: string;
    page?: number;
    limit?: number;
}

/** 预警列表响应 */
export interface AlertListResponse {
    items: AlertInfo[];
    total: number;
}
