/**
 * 智能素材库语义化创作 — 实体解析卡片。
 *
 * 设计意图：
 *   1. 展开层信息：展示 LLM 从用户描述中提取的实体（11 维标签）
 *   2. 微渐变琥珀背景，呼应 Lightbulb 图标（第二章 2.4）
 *   3. 标签色彩遵循 TAG_COLOR 语义系统（第二章 2.5）
 *
 * 信息时效：截至 2026-07-23
 */
import React from 'react';
import { Card, Space, Tag, Tooltip, Typography } from 'antd';
import Icon from '@/components/Icon';
import {
    TAG_TYPE_LABELS,
    type SemanticSearchResult,
    type AssetTagType,
} from '@/services/smart-asset';
import { TAG_COLOR, TAG_ICON } from '../constants';

const { Text } = Typography;

/** StepEntitiesCard 组件 Props */
export interface StepEntitiesCardProps {
    /** 语义搜索结果（含 entities） */
    result: SemanticSearchResult;
}

/** 实体解析卡片组件 */
const StepEntitiesCard: React.FC<StepEntitiesCardProps> = ({ result }) => {
    const renderEntities = () => {
        if (result.entities.length === 0) {
            return (
                <Text type="secondary" style={{ fontSize: 12 }}>
                    本次未识别到实体（降级为关键词匹配）
                </Text>
            );
        }
        return (
            <Space size={8} wrap>
                {result.entities.map((entity, idx) => {
                    const tagType = entity.tagType as AssetTagType;
                    const color = TAG_COLOR[tagType] || '#8E8D89';
                    const iconName = TAG_ICON[tagType] || 'Tag';
                    return (
                        <Tooltip
                            key={`${entity.tagType}-${entity.tagValue}-${idx}`}
                            title={`${TAG_TYPE_LABELS[tagType]} 维度`}
                        >
                            <Tag
                                style={{
                                    padding: '4px 12px',
                                    background: `${color}14`,
                                    border: `1px solid ${color}1F`,
                                    color,
                                    borderRadius: 6,
                                    fontSize: 13,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 6,
                                }}
                            >
                                <Icon name={iconName} size={14} color={color} />
                                <span style={{ fontWeight: 500 }}>{entity.tagValue}</span>
                                <span style={{ fontSize: 11, opacity: 0.6 }}>
                                    {TAG_TYPE_LABELS[tagType]}
                                </span>
                            </Tag>
                        </Tooltip>
                    );
                })}
            </Space>
        );
    };

    return (
        <Card
            title={
                <Space>
                    <Icon name="Lightbulb" size={16} color="#8B6210" />
                    <span>实体解析</span>
                    {result.duration > 0 && (
                        <Text type="secondary" style={{ fontSize: 12, fontWeight: 'normal' }}>
                            耗时 {result.duration}ms
                        </Text>
                    )}
                </Space>
            }
            style={{
                background: 'rgba(212, 165, 116, 0.06)',
                backdropFilter: 'blur(12px)',
                borderRadius: 16,
                boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
            }}
        >
            {renderEntities()}
        </Card>
    );
};

export default StepEntitiesCard;
