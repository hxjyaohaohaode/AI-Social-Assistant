/**
 * 客户跟进模块常量定义。
 *
 * 从 task-detail.tsx / index.tsx / customer-detail.tsx 提取，主文件 ≤300 行合规（设计规范要求）。
 * 色彩均经灰度调和，符合纯硬色禁令。
 */
import type {
    FollowupStatus, FollowupPriority, CustomerStage, CommunicationChannel,
} from '@/types/customer-followup';

export const statusOptions: { value: FollowupStatus; label: string; color: string }[] = [
    { value: 'pending', label: '待处理', color: '#8E8D89' },
    { value: 'in_progress', label: '进行中', color: '#4A6FA5' },
    { value: 'completed', label: '已完成', color: '#3D7A6E' },
    { value: 'cancelled', label: '已取消', color: '#B5B4B0' },
];

export const priorityOptions: { value: FollowupPriority; label: string; color: string }[] = [
    { value: 'low', label: '低', color: '#8E8D89' },
    { value: 'medium', label: '中', color: '#4A6FA5' },
    { value: 'high', label: '高', color: '#8B6210' },
    { value: 'urgent', label: '紧急', color: '#C73E3E' },
];

export const styleOptions = [
    { value: 'professional', label: '专业' },
    { value: 'friendly', label: '亲和' },
    { value: 'concise', label: '简洁' },
    { value: 'persuasive', label: '说服' },
];

/**
 * 任务状态映射（用于 index.tsx TaskCard 标签渲染）
 * 设计规范：禁止纯硬色，使用灰度调和色
 */
export const statusConfig: Record<FollowupStatus, { color: string; label: string }> = {
    pending: { color: '#8E8D89', label: '待处理' },
    in_progress: { color: '#4A6FA5', label: '进行中' },
    completed: { color: '#3D7A6E', label: '已完成' },
    cancelled: { color: '#B5B4B0', label: '已取消' },
};

export const priorityConfig: Record<FollowupPriority, { color: string; label: string }> = {
    low: { color: '#8E8D89', label: '低' },
    medium: { color: '#4A6FA5', label: '中' },
    high: { color: '#8B6210', label: '高' },
    urgent: { color: '#C73E3E', label: '紧急' },
};

/** customer-detail.tsx 客户阶段映射 */
export const stageConfig: Record<CustomerStage, { color: string; label: string }> = {
    lead: { color: '#8E8D89', label: '线索' },
    contacted: { color: '#4A6FA5', label: '已联系' },
    interested: { color: '#8B6210', label: '有意向' },
    converted: { color: '#3D7A6E', label: '已转化' },
    churned: { color: '#C73E3E', label: '已流失' },
};

/** customer-detail.tsx 沟通渠道映射 */
export const channelConfig: Record<CommunicationChannel, { label: string; icon: string }> = {
    private_message: { label: '私信', icon: 'MessageSquare' },
    phone: { label: '电话', icon: 'Phone' },
    email: { label: '邮件', icon: 'Mail' },
    wechat: { label: '微信', icon: 'MessageSquare' },
    other: { label: '其他', icon: 'Bell' },
};
