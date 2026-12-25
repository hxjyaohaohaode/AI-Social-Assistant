/**
 * 智能素材库详情页 — 右侧元数据 + 关联关系列。
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 钩子层信息：核心元数据 Descriptions + 关联关系 List
 *   2. 玻璃质感容器：rgba(250,249,247,0.6) + backdrop-filter blur(10px)（第四章 4.2）
 *   3. 错落布局：元数据卡片与关联卡片上下错落（第三章 3.3）
 *   4. 无边框设计：仅靠留白与色彩差异定义边界（第七章 7.1）
 *   5. 浅色基底：米白 #faf9f7 系列，禁用纯白（第二章 2.1）
 *
 * 信息时效：截至 2026-07-23
 */
import React from 'react';
import { Col, Descriptions, Empty, List, Space, Tag, Typography } from 'antd';
import Icon from '@/components/Icon';
import {
    RELATION_TYPE_LABELS,
    type SmartAsset,
    type SmartAssetRelation,
} from '@/services/smart-asset';
import { SOURCE_LABELS } from '../constants';
import dayjs from 'dayjs';

const { Text, Paragraph } = Typography;

/** DetailMetadataColumn 组件 Props */
export interface DetailMetadataColumnProps {
    /** 当前素材实体 */
    asset: SmartAsset;
    /** 关联关系列表（按 assetId 筛选后的全部关系） */
    relations: SmartAssetRelation[];
}

/** 关联关系类型颜色映射（柔和语义色，遵循色彩系统第二章 2.5） */
const RELATION_COLOR: Record<string, string> = {
    same_person: '#4A6FA5',
    same_scene: '#3D7A6E',
    variant_of: '#6B5B95',
    prequel_of: '#8B6210',
    sequel_of: '#D4A574',
    style_of: '#5B7DB1',
};

/** 右侧元数据 + 关联关系列组件 */
const DetailMetadataColumn: React.FC<DetailMetadataColumnProps> = ({ asset, relations }) => {
    const metadataEntries = Object.entries(asset.metadata ?? {});

    return (
        <Col xs={24} md={12}>
            <Space direction="vertical" size={16} style={{ width: '100%' }}>
                {/* 元数据卡片 */}
                <div
                    style={{
                        padding: '18px 20px',
                        background: 'rgba(250, 249, 247, 0.6)',
                        backdropFilter: 'blur(10px)',
                        borderRadius: 14,
                        boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
                    }}
                >
                    <div style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Icon name="Info" size={16} color="#4A6FA5" />
                        <Text strong style={{ fontSize: 14 }}>
                            素材元数据
                        </Text>
                    </div>
                    <Descriptions
                        size="small"
                        column={1}
                        labelStyle={{
                            width: 96,
                            color: 'var(--text-tertiary, #8E8D89)',
                            fontSize: 12,
                        }}
                        contentStyle={{ fontSize: 12, color: '#1A1A1E' }}
                        items={[
                            { key: 'id', label: '素材 ID', children: asset.id },
                            { key: 'type', label: '类型', children: asset.type === 'image' ? '图片' : '视频' },
                            { key: 'source', label: '来源', children: SOURCE_LABELS[asset.source] || asset.source },
                            {
                                key: 'status',
                                label: '状态',
                                children: (
                                    <Tag
                                        style={{
                                            margin: 0,
                                            background: 'rgba(61, 122, 110, 0.10)',
                                            border: 'none',
                                            color: '#3D7A6E',
                                            borderRadius: 4,
                                        }}
                                    >
                                        {asset.status}
                                    </Tag>
                                ),
                            },
                            {
                                key: 'createdAt',
                                label: '创建时间',
                                children: dayjs(asset.createdAt).format('YYYY-MM-DD HH:mm:ss'),
                            },
                            {
                                key: 'updatedAt',
                                label: '更新时间',
                                children: dayjs(asset.updatedAt).format('YYYY-MM-DD HH:mm:ss'),
                            },
                            {
                                key: 'fileHash',
                                label: '文件哈希',
                                children: asset.fileHash ? (
                                    <Text copyable style={{ fontSize: 12 }}>{asset.fileHash.slice(0, 16)}…</Text>
                                ) : '—',
                            },
                        ]}
                    />
                    <Paragraph
                        type="secondary"
                        style={{ margin: '8px 0 0', fontSize: 11, wordBreak: 'break-all' }}
                    >
                        路径：{asset.filePath}
                    </Paragraph>
                    {metadataEntries.length > 0 && (
                        <Paragraph
                            type="secondary"
                            style={{ margin: '4px 0 0', fontSize: 11, wordBreak: 'break-all' }}
                        >
                            业务元数据：{JSON.stringify(asset.metadata)}
                        </Paragraph>
                    )}
                </div>

                {/* 关联关系卡片 */}
                <div
                    style={{
                        padding: '18px 20px',
                        background: 'rgba(247, 248, 250, 0.6)',
                        backdropFilter: 'blur(10px)',
                        borderRadius: 14,
                        boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
                    }}
                >
                    <div style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Icon name="Link" size={16} color="#4A6FA5" />
                        <Text strong style={{ fontSize: 14 }}>
                            关联关系
                        </Text>
                        <Text type="secondary" style={{ fontSize: 12 }}>
                            {relations.length} 条
                        </Text>
                    </div>
                    {relations.length === 0 ? (
                        <Empty
                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                            description={<Text type="secondary" style={{ fontSize: 12 }}>暂无关联关系</Text>}
                        />
                    ) : (
                        <List
                            size="small"
                            dataSource={relations}
                            renderItem={(rel) => {
                                const color = RELATION_COLOR[rel.relationType] || '#8E8D89';
                                const isFrom = rel.fromAssetId === asset.id;
                                const otherId = isFrom ? rel.toAssetId : rel.fromAssetId;
                                return (
                                    <List.Item style={{ padding: '8px 0', borderBottom: 'none' }}>
                                        <Space size={8} wrap>
                                            <Tag
                                                style={{
                                                    margin: 0,
                                                    background: `${color}14`,
                                                    border: `1px solid ${color}30`,
                                                    color,
                                                    borderRadius: 6,
                                                }}
                                            >
                                                {RELATION_TYPE_LABELS[rel.relationType]}
                                            </Tag>
                                            <Text type="secondary" style={{ fontSize: 12 }}>
                                                {isFrom ? '指向' : '来自'}
                                            </Text>
                                            <Text style={{ fontSize: 12 }}>{otherId.slice(0, 8)}…</Text>
                                            {rel.confidence !== null && (
                                                <Text type="secondary" style={{ fontSize: 11 }}>
                                                    置信度 {(rel.confidence * 100).toFixed(0)}%
                                                </Text>
                                            )}
                                        </Space>
                                    </List.Item>
                                );
                            }}
                        />
                    )}
                </div>
            </Space>
        </Col>
    );
};

export default DetailMetadataColumn;
