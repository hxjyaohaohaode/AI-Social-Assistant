/**
 * 选题规划页 - 引用采集热点列表卡片。
 *
 * 设计意图：
 *   展示最近采集的内容，点击即可填入新建选题表单。
 *   列表项采用透明背景 + 圆角悬浮态，符合《界面设计规范.md》无边框体系。
 *
 * 数据来源：useTopics.recentCollections（GET /api/collection/recent）
 */

import React from 'react';
import { Avatar, Button, Card, Empty, List, Space, Spin, Tag, Typography } from 'antd';
import { FireOutlined, LinkOutlined } from '@ant-design/icons';
import type { CollectedContent } from '@/services/collection';
import { platformLabel } from '../constants';
import dayjs from 'dayjs';

const { Text } = Typography;

interface CollectionListCardProps {
    collections: CollectedContent[];
    loading: boolean;
    onRefresh: () => void;
    onItemClick: (item: CollectedContent) => void;
}

const CollectionListCard: React.FC<CollectionListCardProps> = ({
    collections,
    loading,
    onRefresh,
    onItemClick,
}) => {
    return (
        <Card
            style={{
                marginBottom: 24,
                borderRadius: 12,
                border: 'none',
                boxShadow: '0 1px 3px rgba(26,26,30,0.04)',
            }}
            title={
                <Text strong>
                    <FireOutlined style={{ marginRight: 8, color: '#e8a838' }} />
                    引用采集热点
                    <Text type="secondary" style={{ marginLeft: 8, fontSize: 12, fontWeight: 'normal' }}>
                        点击采集记录可直接填入新建选题表单
                    </Text>
                </Text>
            }
            extra={<Button type="link" onClick={onRefresh} loading={loading}>刷新</Button>}
        >
            <Spin spinning={loading}>
                {collections.length === 0 && !loading ? (
                    <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description="暂无采集热点，请先前往数据采集模块采集内容"
                        style={{ padding: '24px 0' }}
                    />
                ) : (
                    <List
                        dataSource={collections}
                        renderItem={(item) => (
                            <List.Item
                                key={item.id}
                                style={{
                                    cursor: 'pointer',
                                    padding: '12px 8px',
                                    borderRadius: 8,
                                    transition: 'background 200ms',
                                }}
                                onClick={() => onItemClick(item)}
                            >
                                <List.Item.Meta
                                    avatar={
                                        item.coverUrl
                                            ? <Avatar shape="square" size={48} src={item.coverUrl} />
                                            : <Avatar shape="square" size={48} icon={<FireOutlined />} />
                                    }
                                    title={
                                        <Space size={8}>
                                            <Text ellipsis style={{ maxWidth: 480 }}>
                                                {item.title || '(无标题)'}
                                            </Text>
                                            <Tag>{platformLabel(item.platform)}</Tag>
                                            {item.mediaType && <Tag color="blue">{item.mediaType}</Tag>}
                                        </Space>
                                    }
                                    description={
                                        <Space direction="vertical" size={2} style={{ width: '100%' }}>
                                            <Text type="secondary" ellipsis style={{ maxWidth: 600, fontSize: 12 }}>
                                                {item.description || '(无描述)'}
                                            </Text>
                                            <Space size={12} style={{ fontSize: 11 }}>
                                                <Text type="secondary">{item.authorName || '匿名'}</Text>
                                                {item.collectedAt && (
                                                    <Text type="secondary">
                                                        {dayjs(item.collectedAt).format('YYYY-MM-DD HH:mm')}
                                                    </Text>
                                                )}
                                                <LinkOutlined style={{ color: '#4a6fa5' }} />
                                                <Text style={{ color: '#4a6fa5' }}>引用此热点</Text>
                                            </Space>
                                        </Space>
                                    }
                                />
                            </List.Item>
                        )}
                    />
                )}
            </Spin>
        </Card>
    );
};

export default CollectionListCard;
