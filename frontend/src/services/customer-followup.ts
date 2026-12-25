import { get, post, put } from './api';
import type {
    Customer,
    FollowupTask,
    CommunicationRecord,
    FollowupStatistics,
    FollowupFunnelStats,
    CreateFollowupTaskParams,
    UpdateFollowupTaskParams,
    GenerateScriptParams,
    ScriptResult,
    CreateCustomerParams,
    AddCommunicationParams,
    TrackConversionParams,
    FollowupTaskListParams,
    PaginatedResult,
    CommunicationHistoryResult,
    Customer as CustomerType,
} from '@/types/customer-followup';

/** 路径前缀：与后端 customer-followup 模块 controller 对齐 */
const BASE = '/followup';

/** 创建跟进任务 */
export function createFollowupTask(data: CreateFollowupTaskParams) {
    return post<FollowupTask>(`${BASE}/tasks`, data);
}

/** 获取跟进任务列表（分页+筛选） */
export function listFollowupTasks(params: FollowupTaskListParams) {
    return get<PaginatedResult<FollowupTask>>(`${BASE}/tasks`, { params });
}

/** 获取跟进任务详情 */
export function getFollowupTask(id: string) {
    return get<FollowupTask>(`${BASE}/tasks/${id}`);
}

/** 更新跟进任务 */
export function updateFollowupTask(id: string, data: UpdateFollowupTaskParams) {
    return put<FollowupTask>(`${BASE}/tasks/${id}`, data);
}

/** 标记任务完成 */
export function completeFollowupTask(id: string, notes?: string) {
    return post<FollowupTask>(`${BASE}/tasks/${id}/complete`, { notes });
}

/** AI 生成跟进话术（按任务 ID） */
export function generateTaskScript(taskId: string, params: Omit<GenerateScriptParams, 'taskId'>) {
    return post<ScriptResult>(`${BASE}/tasks/${taskId}/generate-script`, params);
}

/** AI 生成跟进话术（按客户 ID，不指定任务） */
export function generateCustomerScript(params: GenerateScriptParams) {
    return post<ScriptResult>(`${BASE}/generate-script`, params);
}

/** 搜索客户列表 */
export function searchCustomers(keyword?: string) {
    return get<CustomerType[]>(`${BASE}/customers`, { params: { keyword } });
}

/** 获取客户详情 */
export function getCustomer(id: string) {
    return get<Customer>(`${BASE}/customers/${id}`);
}

/** 创建客户 */
export function createCustomer(data: CreateCustomerParams) {
    return post<Customer>(`${BASE}/customers`, data);
}

/** 添加客户沟通记录 */
export function addCommunicationRecord(customerId: string, data: AddCommunicationParams) {
    return post<CommunicationRecord>(`${BASE}/customers/${customerId}/communications`, data);
}

/** 获取客户沟通历史 */
export function getCommunicationHistory(customerId: string, page = 1, pageSize = 50) {
    return get<CommunicationHistoryResult>(
        `${BASE}/customers/${customerId}/communications`,
        { params: { page, pageSize } },
    );
}

/** 记录客户转化阶段 */
export function trackConversion(customerId: string, data: TrackConversionParams) {
    return post<Customer>(`${BASE}/customers/${customerId}/conversion`, data);
}

/** 获取转化统计 */
export function getFollowupStatistics() {
    return get<FollowupStatistics>(`${BASE}/statistics`);
}

/**
 * 获取当前用户的今日待跟进任务
 *
 * 设计意图：由原 follow-up 模块迁移而来，对应后端 GET /followup/today。
 * 用于侧边栏徽章和聊天上下文中的"今日待跟进任务数"。
 */
export function listTodayFollowupTasks() {
    return get<FollowupTask[]>(`${BASE}/today`);
}

/**
 * 获取任务维度的转化漏斗统计
 *
 * 设计意图：由原 follow-up 模块迁移而来，对应后端 GET /followup/funnel。
 * 支持按时间范围筛选。
 */
export function getFollowupFunnel(params?: { startDate?: string; endDate?: string }) {
    return get<FollowupFunnelStats>(`${BASE}/funnel`, { params });
}
