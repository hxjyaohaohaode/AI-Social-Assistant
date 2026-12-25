/**
 * 智能素材库聚类管理页 — 单个聚类卡片。
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. Bento Grid 错落布局 + 渐进式入场（第三章 3.3 / 第六章 6.4）
 *   2. 玻璃质感容器：rgba(245,243,239,0.72) + backdrop-filter blur(12px)（第四章 4.2）
 *   3. Spring 物理动画：悬停浮起 -3px + 阴影加深（第六章 6.2）
 *   4. 封面区使用类型色微渐变（第二章 2.4 微渐变规范）
 *
 * 信息时效：截至 2026-07-23
 */
import React from 'react';
import { Col, Typography } from 'antd';
import Icon from '@/components/Icon';
import {
    CLUSTER_TYPE_LABELS,
    type SmartAssetCluster,
} from '@/services/smart-asset';
import { CLUSTER_COLOR, CLUSTER_ICON } from '../constants';
import dayjs from 'dayjs';

const { Text, Paragraph } = Typography;

/** ClusterCard 组件 Props */
export interface ClusterCardProps {
    /** 聚类实体 */
    cluster: SmartAssetCluster;
    /** 在列表中的索引，用于错峰动画 */
    index: number;
    /** 查看聚类详情回调 */
    onViewDetail: (cluster: SmartAssetCluster) => void;
}

/** 单个聚类卡片组件 */
const ClusterCard: React.FC<ClusterCardProps> = ({ cluster, index, onViewDetail }) => {
    const color = CLUSTER_COLOR[cluster.clusterType];
    const iconName = CLUSTER_ICON[cluster.clusterType];
    return (
        <Col xs={24} sm={12} md={8} lg={6}>
            <div
                style={{
                    position: 'relative',
                    background: 'rgba(245, 243, 239, 0.72)',
                    backdropFilter: 'blur(12px)',
                    borderRadius: 16,
                    overflow: 'hidden',
                    transition: 'transform 0.35s var(--spring-medium), box-shadow 0.35s var(--spring-medium)',
                    boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
                    cursor: 'pointer',
                    animation: `pageEnter 0.4s ${index * 50}ms var(--spring-medium) both`,
                }}
                onMouseEnter={(e) => {
                    e.currentTarget.style.transform = 'translateY(-3px)';
                    e.currentTarget.style.boxShadow = '0 10px 18px rgba(26, 26, 30, 0.08)';
                }}
                onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'translateY(0)';
                    e.currentTarget.style.boxShadow = '0 1px 2px rgba(26, 26, 30, 0.04)';
                }}
                onClick={() => onViewDetail(cluster)}
            >
                {/* 封面区：渐变 + 类型图标（coverAssetId 暂未拉取封面素材 URL） */}
                <div
                    style={{
                        height: 140,
                        background: `linear-gradient(135deg, ${color}14 0%, ${color}08 100%)`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        position: 'relative',
                    }}
                >
                    <Icon name={iconName} size={48} color={color} />
                    {/* 类型角标 */}
                    <div
                        style={{
                            position: 'absolute',
                            top: 12,
                            left: 12,
                            padding: '4px 10px',
                            background: 'rgba(250, 249, 247, 0.85)',
                            backdropFilter: 'blur(8px)',
                            borderRadius: 12,
                            fontSize: 12,
                            color,
                        }}
                    >
                        {CLUSTER_TYPE_LABELS[cluster.clusterType]}
                    </div>
                    {/* 素材数量角标 */}
                    <div
                        style={{
                            position: 'absolute',
                            bottom: 12,
                            right: 12,
                            padding: '4px 10px',
                            background: 'rgba(250, 249, 247, 0.85)',
                            backdropFilter: 'blur(8px)',
                            borderRadius: 12,
                            fontSize: 12,
                            color: '#1A1A1E',
                        }}
                    >
                        {cluster.assetCount} 项
                    </div>
                </div>

                {/* 元数据 */}
                <div style={{ padding: '14px 16px' }}>
                    <Text strong ellipsis style={{ display: 'block', maxWidth: '100%' }}>
                        {cluster.clusterName}
                    </Text>
                    {cluster.description && (
                        <Paragraph
                            type="secondary"
                            ellipsis={{ rows: 2 }}
                            style={{ margin: '4px 0 0', fontSize: 12 }}
                        >
                            {cluster.description}
                        </Paragraph>
                    )}
                    <Text type="secondary" style={{ fontSize: 11 }}>
                        创建于 {dayjs(cluster.createdAt).format('YYYY-MM-DD')}
                    </Text>
                </div>
            </div>
        </Col>
    );
};

export default ClusterCard;
