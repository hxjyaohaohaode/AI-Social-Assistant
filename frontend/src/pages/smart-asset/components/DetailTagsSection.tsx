/**
 * 智能素材库详情页 — 11 维标签分组展示区。
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 展开层信息：按 11 维分组展示素材的全部标签（第一章 1.3）
 *   2. 玻璃质感容器：rgba(250,249,247,0.6) + backdrop-filter blur(10px)（第四章 4.2）
 *   3. Spring 错峰入场：相邻卡片延迟 40ms（第六章 6.4 渐进式动效）
 *   4. 微渐变气泡：背景色 + 18% 透明度边框（第二章 2.4 / 7.1 无边框设计）
 *   5. 浅色基底：米白 #faf9f7 系列，禁用纯白（第二章 2.1）
 *
 * 信息时效：截至 2026-07-23
 */
import React, { useMemo } from 'react';
import { Button, Skeleton, Space, Tag, Tooltip, Typography } from 'antd';
import Icon from '@/components/Icon';
import EmptyState from '@/components/EmptyState';
import {
    TAG_TYPE_LABELS,
    type AssetTagType,
    type SmartAssetTag,
} from '@/services/smart-asset';
import { TAG_COLOR, TAG_ICON } from '../constants';

const { Text } = Typography;

/** DetailTagsSection 组件 Props */
export interface DetailTagsSectionProps {
    /** 全部标签（未分组） */
    tags: SmartAssetTag[];
    /** 是否正在加载标签 */
    loading: boolean;
    /** 刷新回调 */
    onRefresh: () => void;
}

/** 11 维标签分组的有序 key 列表（保持展示顺序稳定） */
const TAG_TYPE_ORDER: AssetTagType[] = [
    'person', 'scene', 'action', 'prop', 'emotion',
    'brand', 'time', 'light', 'composition', 'style', 'custom',
];

/** 单个维度分组卡片（内部子组件） */
const TagGroupCard: React.FC<{
    tagType: AssetTagType;
    tags: SmartAssetTag[];
    index: number;
}> = ({ tagType, tags, index }) => {
    const color = TAG_COLOR[tagType];
    return (
        <div
            style={{
                padding: '16px 18px',
                background: 'rgba(250, 249, 247, 0.6)',
                backdropFilter: 'blur(10px)',
                borderRadius: 14,
                boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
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
                {tags.map((tag) => (
                    <Tooltip
                        key={tag.id}
                        title={
                            tag.source === 'ai' && tag.confidence !== null
                                ? `AI 识别 · 置信度 ${(tag.confidence * 100).toFixed(0)}%`
                                : '人工标注'
                        }
                    >
                        <Tag
                            style={{
                                margin: 0,
                                padding: '4px 10px',
                                background: `${color}14`,
                                border: `1px solid ${color}30`,
                                color,
                                borderRadius: 8,
                                fontSize: 12,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                            }}
                        >
                            {tag.tagValue}
                            {tag.source === 'ai' && (
                                <Icon name="Sparkles" size={11} color={color} />
                            )}
                        </Tag>
                    </Tooltip>
                ))}
            </Space>
        </div>
    );
};

/** 11 维标签分组展示区组件 */
const DetailTagsSection: React.FC<DetailTagsSectionProps> = ({ tags, loading, onRefresh }) => {
    /** 按 tagType 分组并保持 11 维顺序 */
    const grouped = useMemo(() => {
        const map: Record<AssetTagType, SmartAssetTag[]> = {
            person: [], scene: [], action: [], prop: [], emotion: [],
            brand: [], time: [], light: [], composition: [], style: [], custom: [],
        };
        for (const tag of tags) {
            const bucket = map[tag.tagType];
            if (bucket) bucket.push(tag);
        }
        return map;
    }, [tags]);

    const visibleGroups = useMemo(
        () => TAG_TYPE_ORDER.filter((t) => grouped[t].length > 0),
        [grouped],
    );

    return (
        <div
            style={{
                marginTop: 24,
                padding: '20px 24px',
                background: 'rgba(245, 243, 239, 0.5)',
                backdropFilter: 'blur(12px)',
                borderRadius: 16,
                boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
            }}
        >
            <Space style={{ width: '100%', justifyContent: 'space-between', marginBottom: 16 }} wrap>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Icon name="Tag" size={18} color="#4A6FA5" />
                    <Text strong style={{ fontSize: 15 }}>
                        标签体系
                    </Text>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                        共 {tags.length} 个标签 · {visibleGroups.length} 个维度
                    </Text>
                </div>
                <Button
                    size="small"
                    icon={React.createElement(Icon, { name: 'Refresh' })}
                    onClick={onRefresh}
                    loading={loading}
                    style={{ borderRadius: 8 }}
                >
                    刷新
                </Button>
            </Space>

            {loading ? (
                <Skeleton active paragraph={{ rows: 6 }} />
            ) : tags.length === 0 ? (
                <EmptyState
                    type="data"
                    description="暂无标签，可点击右上角 AI 识别自动生成"
                    retryText="刷新"
                    onRetry={onRefresh}
                />
            ) : (
                <Space direction="vertical" size={14} style={{ width: '100%' }}>
                    {visibleGroups.map((tagType, idx) => (
                        <TagGroupCard
                            key={tagType}
                            tagType={tagType}
                            tags={grouped[tagType]}
                            index={idx}
                        />
                    ))}
                </Space>
            )}
        </div>
    );
};

export default DetailTagsSection;
