import { get, post, put, del } from './api';
import type {
    StaffInfo,
    ExternalContactInfo,
    ChatRecordInfo,
    TagGroupInfo,
    ContactTagInfo,
    TagRuleInfo,
    CustomerProfileInfo,
    CreateStaffRequest,
    UpdateStaffRequest,
    CreateExternalContactRequest,
    UpdateExternalContactRequest,
    TransferContactsRequest,
    CreateTagRequest,
    UpdateTagRequest,
    CreateTagGroupRequest,
    UpdateTagGroupRequest,
    CreateTagRuleRequest,
    UpdateTagRuleRequest,
    BatchTagContactsRequest,
    UpdateCustomerProfileRequest,
    QueryChatRecordsParams,
    QueryContactsParams,
    PaginatedContacts,
    PaginatedChatRecords,
    TagDistributionItem,
} from '@/types/scrm';

/**
 * 企微 SCRM API 服务。
 *
 * 对应后端端点（前缀 /api/scrm）：
 * - GET    /scrm/staffs                       员工列表
 * - GET    /scrm/staffs/:id                   员工详情
 * - POST   /scrm/staffs                       创建员工
 * - PUT    /scrm/staffs/:id                   更新员工
 * - DELETE /scrm/staffs/:id                   删除员工
 * - POST   /scrm/staffs/transfer              客户继承（员工离职转交）
 * - GET    /scrm/contacts                     客户列表（分页 + 过滤）
 * - GET    /scrm/contacts/:id                 客户详情
 * - POST   /scrm/contacts                     创建客户
 * - PUT    /scrm/contacts/:id                 更新客户
 * - DELETE /scrm/contacts/:id                 删除客户
 * - POST   /scrm/contacts/sync                同步企微外部联系人
 * - GET    /scrm/chat-records                 聊天记录查询
 * - POST   /scrm/chat-records/:id/review      审核聊天记录
 * - GET    /scrm/tags                         标签列表
 * - POST   /scrm/tags                         创建标签
 * - PUT    /scrm/tags/:id                     更新标签
 * - DELETE /scrm/tags/:id                     删除标签
 * - POST   /scrm/tags/batch-apply             批量打标签
 * - GET    /scrm/tags/distribution            标签分布
 * - GET    /scrm/tag-groups                   标签分组列表
 * - POST   /scrm/tag-groups                   创建分组
 * - PUT    /scrm/tag-groups/:id               更新分组
 * - DELETE /scrm/tag-groups/:id               删除分组
 * - GET    /scrm/tag-rules                    标签规则列表
 * - POST   /scrm/tag-rules                    创建规则
 * - PUT    /scrm/tag-rules/:id                更新规则
 * - DELETE /scrm/tag-rules/:id                删除规则
 * - POST   /scrm/tag-rules/execute            执行规则引擎
 * - GET    /scrm/profiles/:contactId          查询客户画像
 * - PUT    /scrm/profiles/:contactId          更新客户画像
 */

// ── 员工管理 ──

export function getStaffs() {
    return get<StaffInfo[]>('/scrm/staffs');
}

export function getStaff(id: string) {
    return get<StaffInfo>(`/scrm/staffs/${id}`);
}

export function createStaff(data: CreateStaffRequest) {
    return post<StaffInfo>('/scrm/staffs', data);
}

export function updateStaff(id: string, data: UpdateStaffRequest) {
    return put<StaffInfo>(`/scrm/staffs/${id}`, data);
}

export function deleteStaff(id: string) {
    return del<{ success: boolean }>(`/scrm/staffs/${id}`);
}

// ── 客户继承 ──

export function transferContacts(data: TransferContactsRequest) {
    return post<{ transferred: number }>('/scrm/staffs/transfer', data);
}

// ── 客户管理 ──

export function getContacts(params: QueryContactsParams = {}) {
    return get<PaginatedContacts>('/scrm/contacts', { params });
}

export function getContact(id: string) {
    return get<ExternalContactInfo>(`/scrm/contacts/${id}`);
}

export function createContact(data: CreateExternalContactRequest) {
    return post<ExternalContactInfo>('/scrm/contacts', data);
}

export function updateContact(id: string, data: UpdateExternalContactRequest) {
    return put<ExternalContactInfo>(`/scrm/contacts/${id}`, data);
}

export function deleteContact(id: string) {
    return del<{ success: boolean }>(`/scrm/contacts/${id}`);
}

export function syncContactsFromWeWork() {
    return post<{ synced: number }>('/scrm/contacts/sync');
}

// ── 聊天记录 ──

export function getChatRecords(params: QueryChatRecordsParams = {}) {
    return get<PaginatedChatRecords>('/scrm/chat-records', { params });
}

export function reviewChatRecord(id: string, remark: string) {
    return post<ChatRecordInfo>(`/scrm/chat-records/${id}/review`, { remark });
}

// ── 标签管理 ──

export function getTags(dimension?: string) {
    const params = dimension ? { dimension } : undefined;
    return get<ContactTagInfo[]>('/scrm/tags', { params });
}

export function getTag(id: string) {
    return get<ContactTagInfo>(`/scrm/tags/${id}`);
}

export function createTag(data: CreateTagRequest) {
    return post<ContactTagInfo>('/scrm/tags', data);
}

export function updateTag(id: string, data: UpdateTagRequest) {
    return put<ContactTagInfo>(`/scrm/tags/${id}`, data);
}

export function deleteTag(id: string) {
    return del<{ success: boolean }>(`/scrm/tags/${id}`);
}

export function batchTagContacts(data: BatchTagContactsRequest) {
    return post<{ success: boolean; affected: number }>('/scrm/tags/batch-apply', data);
}

export function getTagDistribution() {
    return get<TagDistributionItem[]>('/scrm/tags/distribution');
}

// ── 标签分组 ──

export function getTagGroups() {
    return get<TagGroupInfo[]>('/scrm/tag-groups');
}

export function createTagGroup(data: CreateTagGroupRequest) {
    return post<TagGroupInfo>('/scrm/tag-groups', data);
}

export function updateTagGroup(id: string, data: UpdateTagGroupRequest) {
    return put<TagGroupInfo>(`/scrm/tag-groups/${id}`, data);
}

export function deleteTagGroup(id: string) {
    return del<{ success: boolean }>(`/scrm/tag-groups/${id}`);
}

// ── 标签规则 ──

export function getTagRules() {
    return get<TagRuleInfo[]>('/scrm/tag-rules');
}

export function createTagRule(data: CreateTagRuleRequest) {
    return post<TagRuleInfo>('/scrm/tag-rules', data);
}

export function updateTagRule(id: string, data: UpdateTagRuleRequest) {
    return put<TagRuleInfo>(`/scrm/tag-rules/${id}`, data);
}

export function deleteTagRule(id: string) {
    return del<{ success: boolean }>(`/scrm/tag-rules/${id}`);
}

export function executeTagRules() {
    return post<{ success: boolean; hitCount: number }>('/scrm/tag-rules/execute');
}

// ── 客户画像 ──

export function getCustomerProfile(contactId: string) {
    return get<CustomerProfileInfo>(`/scrm/profiles/${contactId}`);
}

export function updateCustomerProfile(contactId: string, data: UpdateCustomerProfileRequest) {
    return put<CustomerProfileInfo>(`/scrm/profiles/${contactId}`, data);
}
