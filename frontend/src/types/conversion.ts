/**
 * 转化追踪 - 类型定义
 *
 * 与后端 backend/src/modules/conversion-tracking/ 严格对齐：
 *   - entities/conversion-event.entity.ts
 *   - dto/conversion-tracking.dto.ts
 *   - services/conversion-tracking.service.ts
 *   - services/repurchase-analysis.service.ts
 *
 * 信息时效：截至 2026-07-18
 */

/**
 * 转化事件类型（与后端 ConversionEventType 严格对齐）
 * - order: 下单
 * - payment: 付款
 * - repurchase: 复购
 * - refund: 退款
 * - churn: 流失
 */
export type ConversionEventType = 'order' | 'payment' | 'repurchase' | 'refund' | 'churn';

/**
 * 转化事件来源渠道
 */
export type ConversionSource =
    | 'douyin'
    | 'xiaohongshu'
    | 'wechat_channel'
    | 'manual'
    | 'system'
    | 'import'
    | 'other';

/**
 * 转化事件实体（与后端 ConversionEventEntity 字段对齐）
 */
export interface ConversionEvent {
    id: string;
    /** 客户 ID（必填，关联 customer 表） */
    customerId: string;
    /** 关联线索 ID（可空） */
    leadId?: string | null;
    /** 关联跟进任务 ID（可空） */
    taskId?: string | null;
    /** 事件类型 */
    eventType: ConversionEventType;
    /** 来源渠道 */
    source: ConversionSource | string;
    /** 金额（单位：元） */
    amount: number;
    /** 货币（默认 CNY） */
    currency: string;
    /** 商品 SKU */
    productSku?: string | null;
    /** 订单号 */
    orderNo?: string | null;
    /** 备注 */
    note?: string | null;
    /** 发生时间 */
    occurredAt: string;
    /** 操作人 ID */
    operatorId?: string | null;
    createdAt: string;
    updatedAt: string;
}

/**
 * 创建转化事件 DTO
 */
export interface CreateConversionEventDto {
    customerId: string;
    leadId?: string;
    taskId?: string;
    eventType: ConversionEventType;
    source?: ConversionSource | string;
    amount?: number;
    currency?: string;
    productSku?: string;
    orderNo?: string;
    note?: string;
    occurredAt?: string;
}

/**
 * 查询转化事件参数
 */
export interface QueryConversionEventsParams {
    customerId?: string;
    leadId?: string;
    eventType?: ConversionEventType;
    startDate?: string;
    endDate?: string;
    page?: number;
    pageSize?: number;
}

/**
 * 分页结果
 */
export interface PaginatedEvents {
    items: ConversionEvent[];
    total: number;
    page: number;
    pageSize: number;
}

/**
 * LTV 计算结果
 */
export interface CustomerLTV {
    customerId: string;
    totalOrderAmount: number;
    totalPaymentAmount: number;
    totalRefundAmount: number;
    /** LTV = 订单总额 + 付款总额 - 退款总额 */
    ltv: number;
    orderCount: number;
    paymentCount: number;
    refundCount: number;
}

/**
 * 转化漏斗分析结果
 */
export interface ConversionFunnel {
    /** 时间范围 */
    startDate?: string;
    endDate?: string;
    /** 各阶段数量 */
    stages: {
        leads: number;
        followups: number;
        orders: number;
        payments: number;
        repurchases: number;
    };
    /** 各阶段转化率 */
    rates: {
        leadToFollowup: number;
        followupToOrder: number;
        orderToPayment: number;
        paymentToRepurchase: number;
        /** 整体转化率（线索→复购） */
        overall: number;
    };
}

/**
 * 转化率统计（按事件类型聚合）
 */
export interface ConversionRateStats {
    startDate?: string;
    endDate?: string;
    byEventType: Array<{
        eventType: ConversionEventType;
        count: number;
        totalAmount: number;
    }>;
    totalEvents: number;
    totalAmount: number;
}

/**
 * 高价值复购客户
 */
export interface RepurchaseCustomer {
    customerId: string;
    customerName?: string;
    repurchaseCount: number;
    totalAmount: number;
    ltv: number;
    lastRepurchaseAt: string;
    /** 识别原因（如"LTV Top 20%"或"复购≥3次"） */
    reason: string;
}

/**
 * 复购提醒
 */
export interface RepurchaseReminder {
    customerId: string;
    customerName?: string;
    lastOrderAt: string;
    daysSinceLastOrder: number;
    expectedRepurchaseCycle: number;
    /** 建议的复购日期（已过期） */
    suggestedDate: string;
    /** 历史 LTV */
    ltv: number;
    /** 历史订单数 */
    orderCount: number;
}

/**
 * 复购周期分析结果
 */
export interface RepurchaseCycleAnalysis {
    /** 平均复购周期（天） */
    averageCycle: number;
    /** 中位数复购周期（天） */
    medianCycle: number;
    /** 最短复购周期（天） */
    minCycle: number;
    /** 最长复购周期（天） */
    maxCycle: number;
    /** 参与统计的客户数 */
    customerCount: number;
    /** 周期分布（按区间统计） */
    distribution: Array<{
        range: string;
        count: number;
        percentage: number;
    }>;
}

/**
 * 查询复购提醒参数
 */
export interface QueryRepurchaseReminderParams {
    /** 复购周期天数（默认 30） */
    cycleDays?: number;
}
