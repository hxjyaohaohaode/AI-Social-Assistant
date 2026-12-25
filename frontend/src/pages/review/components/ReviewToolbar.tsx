import React from 'react';
import { Progress, Segmented, Select, Space, Typography, Tag } from 'antd';
import Icon from '@/components/Icon';
import {
    FILTER_TYPE_OPTIONS,
    FILTER_PLATFORM_OPTIONS,
    FILTER_URGENCY_OPTIONS,
    type ContentTypeFilter,
    type UrgencyFilter,
} from '../constants';

const { Title } = Typography;

/**
 * 审核中心顶部工具栏（从 index.tsx 抽离）
 *
 * 设计规范合规：
 * - 玻璃质感（backdrop-filter blur(12px) + 半透明背景 rgba(250,249,247,0.85)）
 * - 透明边框（rgba(209,208,204,0.25) 符合 10-20% 不透明度规范）
 * - Lucide SVG 图标
 * - 靛青主色 #4A6FA5（灰度调和）
 *
 * 功能：标题 + 当前进度 Tag + 3 个筛选器（内容类型/平台/紧急度）+ 进度条
 */
const ReviewToolbar: React.FC<{
    currentIndex: number;
    total: number;
    reviewed: number;
    filterType: ContentTypeFilter;
    filterPlatform: string;
    filterUrgency: UrgencyFilter;
    onFilterTypeChange: (v: ContentTypeFilter) => void;
    onFilterPlatformChange: (v: string) => void;
    onFilterUrgencyChange: (v: UrgencyFilter) => void;
}> = ({
    currentIndex, total, reviewed,
    filterType, filterPlatform, filterUrgency,
    onFilterTypeChange, onFilterPlatformChange, onFilterUrgencyChange,
}) => {
    return (
        <div
            style={{
                padding: '16px 20px',
                background: 'rgba(250, 249, 247, 0.85)',
                backdropFilter: 'blur(12px)',
                borderRadius: 14,
                border: '1px solid rgba(209, 208, 204, 0.25)',
            }}
        >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 12 }}>
                <Space size={12} align="center">
                    <Icon name="Search" size={20} color="#4A6FA5" />
                    <Title level={4} style={{ margin: 0 }}>
                        快速审核
                    </Title>
                    <Tag style={{ background: 'rgba(74, 111, 165, 0.08)', border: 'none', color: '#4A6FA5' }}>
                        当前 {Math.min(currentIndex + 1, total)} / {total} 待审
                    </Tag>
                </Space>
                <Space size={8} wrap>
                    <Segmented
                        value={filterType}
                        onChange={(v) => onFilterTypeChange(v as ContentTypeFilter)}
                        options={FILTER_TYPE_OPTIONS}
                        size="small"
                    />
                    <Select
                        size="small"
                        value={filterPlatform}
                        onChange={onFilterPlatformChange}
                        style={{ width: 110 }}
                        options={FILTER_PLATFORM_OPTIONS}
                    />
                    <Select
                        size="small"
                        value={filterUrgency}
                        onChange={(v) => onFilterUrgencyChange(v as UrgencyFilter)}
                        style={{ width: 110 }}
                        options={FILTER_URGENCY_OPTIONS}
                    />
                </Space>
            </div>
            <Progress
                percent={total === 0 ? 0 : Math.round((reviewed / total) * 100)}
                strokeColor={{ from: '#5B7FB5', to: '#4A6FA5' }}
                size="small"
                showInfo={false}
            />
        </div>
    );
};

export default ReviewToolbar;
