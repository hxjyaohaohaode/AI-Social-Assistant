/**
 * 选题规划页 - 常量与映射表。
 *
 * 设计意图：
 *   将平台选项、流量/状态的颜色与中文映射集中管理，
 *   避免在主组件中混杂大量字面量，遵循《界面设计规范.md》
 *   第二章「色彩系统」灰度调和原则（避免纯硬色）。
 *
 * 信息时效：截至 2026-07-17
 */

import type { TrafficLevel, TopicStatus } from '@/types/closed-loop';

/** 平台选项（用于 Select / Segmented 等控件） */
export const PLATFORM_OPTIONS = [
    { value: 'douyin', label: '抖音' },
    { value: 'xiaohongshu', label: '小红书' },
    { value: 'wechat_channel', label: '微信视频号' },
    { value: 'bilibili', label: 'B站' },
] as const;

/** 流量级别颜色映射（柔和色调） */
export const TRAFFIC_COLOR_MAP: Record<TrafficLevel, string> = {
    low: '#8c8c8c',
    medium: '#4a6fa5',
    high: '#e8a838',
    viral: '#C73E3E',
};

/** 流量级别中文标签 */
export const TRAFFIC_LABEL_MAP: Record<TrafficLevel, string> = {
    low: '低流量',
    medium: '中流量',
    high: '高流量',
    viral: '爆款潜力',
};

/** 选题状态颜色映射 */
export const STATUS_COLOR_MAP: Record<TopicStatus, string> = {
    draft: '#8c8c8c',
    approved: '#4a6fa5',
    in_progress: '#e8a838',
    completed: '#52a88e',
    archived: '#bfbfbf',
};

/** 选题状态中文标签 */
export const STATUS_LABEL_MAP: Record<TopicStatus, string> = {
    draft: '草稿',
    approved: '已批准',
    in_progress: '进行中',
    completed: '已完成',
    archived: '已归档',
};

/** 历史选题来源筛选选项 */
export const HISTORY_SOURCE_OPTIONS = [
    { value: '', label: '全部来源' },
    { value: 'ai_recommend', label: 'AI 推荐（含热点生成）' },
    { value: 'data_insight', label: '数据洞察' },
    { value: 'manual', label: '手动创建' },
] as const;

/** 平台编码 -> 中文名称 */
export const platformLabel = (platform: string): string => {
    return PLATFORM_OPTIONS.find((opt) => opt.value === platform)?.label || platform;
};
