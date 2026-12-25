/**
 * 智能素材库语义化创作 — 匹配素材网格（含单卡片 StepMatchCard）。
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. Bento Grid 错落布局 + 渐进式入场（第三章 3.3 / 第六章 6.4）
 *   2. Spring 物理动画：悬停浮起 -3px + 微缩放（第六章 6.2）
 *   3. 选中态：2px 主色内描边 + 浅色叠加层
 *   4. 右上角分数角标使用玻璃质感（第四章 4.2）
 *
 * 信息时效：截至 2026-07-23
 */
import React from 'react';
import { Card, Col, Row, Typography } from 'antd';
import Icon from '@/components/Icon';
import EmptyState from '@/components/EmptyState';
import {
    buildAssetUrl,
    type SemanticSearchResult,
} from '@/services/smart-asset';

const { Paragraph } = Typography;

/** StepMatchGrid 组件 Props */
export interface StepMatchGridProps {
    /** 语义搜索结果（仅使用 results 字段） */
    result: SemanticSearchResult;
    /** 已选中的素材 ID 列表 */
    selectedAssetIds: string[];
    /** 切换素材选中态 */
    onToggle: (assetId: string) => void;
}

type MatchItem = SemanticSearchResult['results'][number];

/** 单个匹配素材卡片（内部子组件，不导出） */
const StepMatchCard: React.FC<{
    item: MatchItem;
    index: number;
    isSelected: boolean;
    onToggle: (assetId: string) => void;
}> = ({ item, index, isSelected, onToggle }) => {
    const thumbUrl = buildAssetUrl(item.asset.thumbnailPath) || buildAssetUrl(item.asset.filePath);
    const scorePercent = Math.round(item.score * 100);
    return (
        <Col key={item.asset.id} xs={24} sm={12} md={8} lg={6}>
            <div
                onClick={() => onToggle(item.asset.id)}
                style={{
                    position: 'relative',
                    background: isSelected ? 'rgba(74, 111, 165, 0.08)' : 'rgba(245, 243, 239, 0.72)',
                    backdropFilter: 'blur(12px)',
                    borderRadius: 14,
                    overflow: 'hidden',
                    cursor: 'pointer',
                    transition: 'transform 0.35s var(--spring-medium), box-shadow 0.35s var(--spring-medium)',
                    boxShadow: isSelected
                        ? '0 0 0 2px rgba(74, 111, 165, 0.4), 0 4px 8px rgba(74, 111, 165, 0.1)'
                        : '0 1px 2px rgba(26, 26, 30, 0.04)',
                    animation: `pageEnter 0.4s ${index * 60}ms var(--spring-medium) both`,
                }}
                onMouseEnter={(e) => {
                    e.currentTarget.style.transform = 'translateY(-3px) scale(1.01)';
                }}
                onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'translateY(0) scale(1)';
                }}
            >
                <div style={{ position: 'relative', height: 160, background: '#E8E7E3' }}>
                    {thumbUrl ? (
                        <img src={thumbUrl} alt={item.asset.id} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                        <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <Icon name={item.asset.type === 'image' ? 'Image' : 'Video'} size={40} color="#B5B4B0" />
                        </div>
                    )}
                    <div
                        style={{
                            position: 'absolute',
                            top: 10,
                            right: 10,
                            padding: '3px 10px',
                            background: 'rgba(74, 111, 165, 0.85)',
                            backdropFilter: 'blur(8px)',
                            borderRadius: 10,
                            color: '#FAF9F7',
                            fontSize: 12,
                            fontWeight: 500,
                        }}
                    >
                        {scorePercent}%
                    </div>
                    {isSelected && (
                        <div
                            style={{
                                position: 'absolute',
                                top: 10,
                                left: 10,
                                width: 24,
                                height: 24,
                                borderRadius: '50%',
                                background: '#4A6FA5',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                            }}
                        >
                            <Icon name="Check" size={14} color="#FAF9F7" />
                        </div>
                    )}
                </div>
                <div style={{ padding: '10px 12px' }}>
                    <Paragraph style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                        {item.matchReasons.length > 0 ? item.matchReasons.slice(0, 2).join('；') : '关键词模糊匹配'}
                    </Paragraph>
                </div>
            </div>
        </Col>
    );
};

/** 匹配素材网格组件 */
const StepMatchGrid: React.FC<StepMatchGridProps> = ({
    result,
    selectedAssetIds,
    onToggle,
}) => {
    return (
        <Card
            title={
                <span>
                    <Icon name="Image" size={16} color="#4A6FA5" />{' '}
                    匹配素材（{result.results.length}）· 已选 {selectedAssetIds.length}
                </span>
            }
            style={{
                background: 'rgba(250, 249, 247, 0.85)',
                backdropFilter: 'blur(12px)',
                borderRadius: 16,
                boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
            }}
        >
            {result.results.length === 0 ? (
                <EmptyState type="search" description="未匹配到相关素材，可尝试调整描述或上传更多素材" />
            ) : (
                <Row gutter={[16, 16]}>
                    {result.results.map((item, idx) => (
                        <StepMatchCard
                            key={item.asset.id}
                            item={item}
                            index={idx}
                            isSelected={selectedAssetIds.includes(item.asset.id)}
                            onToggle={onToggle}
                        />
                    ))}
                </Row>
            )}
        </Card>
    );
};

export default StepMatchGrid;
