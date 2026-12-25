import { get, post } from './api';
import type {
    ConversionEvent,
    CreateConversionEventDto,
    QueryConversionEventsParams,
    PaginatedEvents,
    CustomerLTV,
    ConversionFunnel,
    ConversionRateStats,
    RepurchaseCustomer,
    RepurchaseReminder,
    RepurchaseCycleAnalysis,
    QueryRepurchaseReminderParams,
} from '@/types/conversion';

/**
 * 转化追踪 API 服务
 *
 * 与后端路由对齐（前缀 /api/conversion-tracking）：
 *   POST   /events                          记录转化事件
 *   POST   /events/batch                    批量记录转化事件
 *   GET    /events                          分页查询转化事件
 *   GET    /ltv/:customerId                 计算客户 LTV
 *   GET    /funnel                          转化漏斗分析
 *   GET    /conversion-rate                 转化率统计
 *   GET    /repurchase/customers            识别高价值复购客户
 *   GET    /repurchase/reminders            复购提醒
 *   GET    /repurchase/cycle-analysis       复购周期分析
 *
 * 信息时效：截至 2026-07-18
 */

const BASE = '/conversion-tracking';

/**
 * 记录单个转化事件
 * 后端路由：POST /conversion-tracking/events
 */
export function recordConversionEvent(dto: CreateConversionEventDto) {
    return post<ConversionEvent>(`${BASE}/events`, dto);
}

/**
 * 批量记录转化事件
 * 后端路由：POST /conversion-tracking/events/batch
 */
export function batchRecordConversionEvents(events: CreateConversionEventDto[]) {
    return post<{ inserted: number; failed: number }>(`${BASE}/events/batch`, { events });
}

/**
 * 分页查询转化事件
 * 后端路由：GET /conversion-tracking/events
 */
export function getConversionEvents(params: QueryConversionEventsParams) {
    return get<PaginatedEvents>(`${BASE}/events`, { params });
}

/**
 * 计算客户生命周期价值（LTV）
 * 后端路由：GET /conversion-tracking/ltv/:customerId
 *
 * LTV = 订单总额 + 付款总额 - 退款总额
 */
export function getCustomerLTV(customerId: string) {
    return get<CustomerLTV>(`${BASE}/ltv/${customerId}`);
}

/**
 * 转化漏斗分析（线索→跟进→成交→复购）
 * 后端路由：GET /conversion-tracking/funnel
 */
export function getConversionFunnel(params?: { startDate?: string; endDate?: string }) {
    return get<ConversionFunnel>(`${BASE}/funnel`, { params });
}

/**
 * 转化率统计（按事件类型聚合）
 * 后端路由：GET /conversion-tracking/conversion-rate
 */
export function getConversionRate(params?: { startDate?: string; endDate?: string }) {
    return get<ConversionRateStats>(`${BASE}/conversion-rate`, { params });
}

/**
 * 识别高价值复购客户
 * 后端路由：GET /conversion-tracking/repurchase/customers
 *
 * 识别规则：LTV Top 20% 或复购次数 ≥ 3
 */
export function getRepurchaseCustomers(limit = 100) {
    return get<RepurchaseCustomer[]>(`${BASE}/repurchase/customers`, { params: { limit } });
}

/**
 * 复购提醒：识别应复购但未复购的客户
 * 后端路由：GET /conversion-tracking/repurchase/reminders
 *
 * 逻辑：已下单但超过 cycleDays 天未复购的客户
 */
export function getRepurchaseReminders(params?: QueryRepurchaseReminderParams) {
    return get<RepurchaseReminder[]>(`${BASE}/repurchase/reminders`, {
        params: { cycleDays: params?.cycleDays ?? 30 },
    });
}

/**
 * 复购周期分析（平均/中位数/分布）
 * 后端路由：GET /conversion-tracking/repurchase/cycle-analysis
 */
export function getRepurchaseCycleAnalysis() {
    return get<RepurchaseCycleAnalysis>(`${BASE}/repurchase/cycle-analysis`);
}
