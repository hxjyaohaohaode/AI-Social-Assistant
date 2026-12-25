/**
 * 智能素材库标签管理页 — 标签云组件（支持分组模式 / 单维度模式）。
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 展开层信息：标签云气泡展示，字号依据素材数量微调（错落感）
 *   2. Spring 动效：错峰入场 30ms 延迟（第六章 6.4）
 *   3. 微渐变气泡：背景色 + 18% 透明度边框（第二章 2.4 / 7.1 无边框设计）
 *   4. 全部模式：按 11 维分组；单维度模式：扁平展示
 *
 * 信息时效：截至 2026-07-23
 */
import React from 'react';
import { Card, Space, Typography } from 'antd';
import Icon from '@/components/Icon';
import EmptyState from '@/components/EmptyState';
import {
    TAG_TYPE_LABELS,
    type AssetTagType,
} from '@/services/smart-asset';
import { TAG_COLOR, TAG_ICON } from '../constants';

const { Text } = Typography;

/** 聚合后的标签项（与 tags.tsx 中的 AggregatedTag 结构对齐） */
export interface AggregatedTag {
    tagType: AssetTagType;
    tagValue: string;
    count: number;
}

/** TagsCloud 组件 Props */
export interface TagsCloudProps {
    /** 当前激活的维度（'all' 进入分组模式，其他进入单维度模式） */
    activeType: 'all' | AssetTagType;
    /** 已聚合的全部标签（已按 count 倒序） */
    aggregatedTags: AggregatedTag[];
    /** 按 tagType 分组的标签（仅在 'all' 模式下使用） */
    groupedTags: Record<AssetTagType, AggregatedTag[]>;
    /** 点击单个标签回调 */
    onTagClick: (tag: AggregatedTag) => void;
    /** 数据为空时的刷新回调 */
    onRefresh: () => void;
}

/** 单个标签气泡（内部子组件） */
const TagBubble: React.FC<{
    tag: AggregatedTag;
    index: number;
    onClick: (tag: AggregatedTag) => void;
}> = ({ tag, index, onClick }) => {
    const color = TAG_COLOR[tag.tagType];
    const iconName = TAG_ICON[tag.tagType];
    // 字号依据素材数量微调（错落感）
    const fontSize = 12 + Math.min(tag.count, 8);
    return (
        <span
            style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '6px 12px',
                background: `${color}10`,
                border: `1px solid ${color}30`,
                color,
                borderRadius: 16,
                fontSize,
                cursor: 'pointer',
                transition: 'transform 0.25s var(--spring-medium), box-shadow 0.25s var(--spring-medium)',
                animation: `pageEnter 0.3s ${index * 30}ms var(--spring-medium) both`,
            }}
            onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-2px)';
                e.currentTarget.style.boxShadow = `0 4px 10px ${color}20`;
            }}
            onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'translateY(0)';
                e.currentTarget.style.boxShadow = 'none';
            }}
            onClick={() => onClick(tag)}
        >
            <Icon name={iconName} size={14} color={color} />
            <span style={{ fontWeight: 500 }}>{tag.tagValue}</span>
            <span
                style={{
                    fontSize: 11,
                    opacity: 0.75,
                    padding: '0 6px',
                    background: `${color}1F`,
                    borderRadius: 8,
                }}
            >
                {tag.count}
            </span>
        </span>
    );
};

/** 单个分组卡片（内部子组件） */
const GroupedCard: React.FC<{
    tagType: AssetTagType;
    tags: AggregatedTag[];
    index: number;
    onTagClick: (tag: AggregatedTag) => void;
}> = ({ tagType, tags, index, onTagClick }) => {
    const color = TAG_COLOR[tagType];
    return (
        <Card
            size="small"
            style={{
                background: 'rgba(250, 249, 247, 0.6)',
                backdropFilter: 'blur(10px)',
                borderRadius: 14,
                boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
                cursor: 'default',
                transition: 'transform 0.3s var(--spring-medium), box-shadow 0.3s var(--spring-medium)',
                animation: `pageEnter 0.4s ${Math.min(index, 8) * 40}ms var(--spring-medium) both`,
            }}
            onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-2px)';
                e.currentTarget.style.boxShadow = '0 6px 14px rgba(26, 26, 30, 0.06)';
            }}
            onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'translateY(0)';
                e.currentTarget.style.boxShadow = '0 1px 2px rgba(26, 26, 30, 0.04)';
            }}
        >
            <div style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
                <Icon name={TAG_ICON[tagType]} size={16} color={color} />
                <Text strong style={{ color }}>
                    {TAG_TYPE_LABELS[tagType]}
                </Text>
                <Text type="secondary" style={{ fontSize: 12 }}>
                    {tags.length} 个标签
                </Text>
            </div>
            <Space size={8} wrap>
                {tags.map((tag, idx) => (
                    <TagBubble key={`${tag.tagType}-${tag.tagValue}`} tag={tag} index={idx} onClick={onTagClick} />
                ))}
            </Space>
        </Card>
    );
};

/** 标签云组件 */
const TagsCloud: React.FC<TagsCloudProps> = ({
    activeType,
    aggregatedTags,
    groupedTags,
    onTagClick,
    onRefresh,
}) => {
    // 全部模式：按 11 维分组展示
    if (activeType === 'all') {
        const tagTypes = Object.keys(groupedTags) as AssetTagType[];
        const visibleGroups = tagTypes.filter((t) => groupedTags[t].length > 0);
        if (visibleGroups.length === 0) {
            return (
                <EmptyState
                    type="data"
                    description="暂无标签数据，可上传素材并触发 AI 识别后自动生成"
                    retryText="刷新"
                    onRetry={onRefresh}
                />
            );
        }
        return (
            <Space direction="vertical" size={20} style={{ width: '100%' }}>
                {visibleGroups.map((tagType, idx) => (
                    <GroupedCard
                        key={tagType}
                        tagType={tagType}
                        tags={groupedTags[tagType]}
                        index={idx}
                        onTagClick={onTagClick}
                    />
                ))}
            </Space>
        );
    }

    // 单维度模式：扁平展示当前维度下的标签
    if (aggregatedTags.length === 0) {
        return (
            <EmptyState
                type="data"
                description="暂无标签数据，可上传素材并触发 AI 识别后自动生成"
                retryText="刷新"
                onRetry={onRefresh}
            />
        );
    }
    const color = TAG_COLOR[activeType];
    return (
        <Card
            style={{
                background: 'rgba(250, 249, 247, 0.6)',
                backdropFilter: 'blur(10px)',
                borderRadius: 14,
                boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
            }}
        >
            <div style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
                <Icon name={TAG_ICON[activeType]} size={16} color={color} />
                <Text strong style={{ color }}>
                    {TAG_TYPE_LABELS[activeType]}
                </Text>
                <Text type="secondary" style={{ fontSize: 12 }}>
                    {aggregatedTags.length} 个标签
                </Text>
            </div>
            <Space size={8} wrap>
                {aggregatedTags.map((tag, idx) => (
                    <TagBubble key={`${tag.tagType}-${tag.tagValue}`} tag={tag} index={idx} onClick={onTagClick} />
                ))}
            </Space>
        </Card>
    );
};

export default TagsCloud;
