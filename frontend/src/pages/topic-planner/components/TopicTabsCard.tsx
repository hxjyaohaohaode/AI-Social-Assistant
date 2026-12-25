/**
 * 选题规划页 - 选题 Tab 卡片（当前选题 + 历史选题）。
 *
 * 设计意图：
 *   1. 当前选题：卡片网格展示，含状态切换（草稿→已批准→进行中→已完成）和删除
 *   2. 历史选题：按来源筛选（manual/ai_recommend/data_insight），列表形式展示，支持复用
 *   3. 状态色与流量色遵循灰度调和原则
 *
 * 数据来源：useTopics.topics / historyTopics
 */

import React from 'react';
import {
    Avatar, Button, Card, Col, Empty, List, Rate, Row, Select, Space, Spin, Tag, Tabs, Typography,
} from 'antd';
import { BulbOutlined, HistoryOutlined, RocketOutlined } from '@ant-design/icons';
import type { Topic, TopicSource, TopicStatus } from '@/types/closed-loop';
import {
    HISTORY_SOURCE_OPTIONS,
    STATUS_COLOR_MAP,
    STATUS_LABEL_MAP,
    TRAFFIC_COLOR_MAP,
    TRAFFIC_LABEL_MAP,
    platformLabel,
} from '../constants';
import dayjs from 'dayjs';

const { Title, Text, Paragraph } = Typography;

interface TopicTabsCardProps {
    activeTab: 'current' | 'history';
    onTabChange: (key: 'current' | 'history') => void;

    /** 当前选题 */
    topics: Topic[];
    topicsLoading: boolean;
    onStatusChange: (id: string, status: TopicStatus) => void;
    onDelete: (id: string, title: string) => void;

    /** 历史选题 */
    historyTopics: Topic[];
    historyLoading: boolean;
    historySource: TopicSource | '';
    onHistorySourceChange: (source: TopicSource | '') => void;
    onReloadHistory: () => void;
    onAdoptTopic: (topic: Topic) => void;
}

const TopicTabsCard: React.FC<TopicTabsCardProps> = ({
    activeTab,
    onTabChange,
    topics,
    topicsLoading,
    onStatusChange,
    onDelete,
    historyTopics,
    historyLoading,
    historySource,
    onHistorySourceChange,
    onReloadHistory,
    onAdoptTopic,
}) => {
    return (
        <Card style={{ marginBottom: 24, borderRadius: 12, border: 'none', boxShadow: '0 1px 3px rgba(26,26,30,0.04)' }}>
            <Tabs
                activeKey={activeTab}
                onChange={(key) => onTabChange(key as 'current' | 'history')}
                items={[
                    {
                        key: 'current',
                        label: (
                            <Space size={6}>
                                <BulbOutlined />
                                <span>当前选题</span>
                                {topics.length > 0 && <Tag style={{ marginLeft: 4 }}>{topics.length}</Tag>}
                            </Space>
                        ),
                        children: (
                            <Spin spinning={topicsLoading}>
                                {topics.length === 0 && !topicsLoading ? (
                                    <Empty description="暂无选题，点击上方「智能推荐」或「基于热点生成选题」" style={{ marginTop: 60 }} />
                                ) : (
                                    <Row gutter={[16, 16]}>
                                        {topics.map((topic) => (
                                            <Col xs={24} sm={12} lg={8} key={topic.id}>
                                                <Card hoverable style={{ borderRadius: 12, border: 'none', boxShadow: '0 2px 8px rgba(0,0,0,0.06)', height: '100%' }} styles={{ body: { padding: 20 } }}>
                                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
                                                        <Tag color={TRAFFIC_COLOR_MAP[topic.trafficLevel]}>{TRAFFIC_LABEL_MAP[topic.trafficLevel]}</Tag>
                                                        <Tag color={STATUS_COLOR_MAP[topic.status]}>{STATUS_LABEL_MAP[topic.status]}</Tag>
                                                    </div>
                                                    <Title level={5} style={{ marginBottom: 8, lineHeight: 1.4 }}>{topic.title}</Title>
                                                    <Paragraph type="secondary" ellipsis={{ rows: 2 }} style={{ marginBottom: 12, fontSize: 13 }}>{topic.description}</Paragraph>
                                                    <div style={{ marginBottom: 12 }}>
                                                        <Space size={[4, 4]} wrap>
                                                            {topic.keywords?.map((kw) => <Tag key={kw} style={{ fontSize: 11, borderRadius: 4 }}>{kw}</Tag>)}
                                                        </Space>
                                                    </div>
                                                    <Row gutter={16} style={{ marginBottom: 12 }}>
                                                        <Col span={12}>
                                                            <Text type="secondary" style={{ fontSize: 12 }}>预期效果</Text>
                                                            <div><Rate disabled value={topic.expectedEffect / 2} allowHalf style={{ fontSize: 14 }} /></div>
                                                        </Col>
                                                        <Col span={12}>
                                                            <Text type="secondary" style={{ fontSize: 12 }}>创作难度</Text>
                                                            <div><Rate disabled value={topic.difficulty / 2} allowHalf style={{ fontSize: 14 }} /></div>
                                                        </Col>
                                                    </Row>
                                                    {topic.differentiation && (
                                                        <div style={{ marginBottom: 12, padding: 8, background: '#f5f3ef', borderRadius: 8 }}>
                                                            <Text type="secondary" style={{ fontSize: 11 }}>差异化策略</Text>
                                                            <Paragraph style={{ marginBottom: 0, fontSize: 12, marginTop: 2 }}>{topic.differentiation}</Paragraph>
                                                        </div>
                                                    )}
                                                    {topic.aiReason && (
                                                        <div style={{ marginBottom: 12 }}>
                                                            <Text type="secondary" style={{ fontSize: 11 }}>AI 推荐理由</Text>
                                                            <Paragraph style={{ marginBottom: 0, fontSize: 12, marginTop: 2, color: '#4a6fa5' }}>{topic.aiReason}</Paragraph>
                                                        </div>
                                                    )}
                                                    <div style={{ borderTop: '1px solid rgba(26,26,30,0.04)', paddingTop: 12, marginTop: 'auto' }}>
                                                        <Space size={[8, 4]} wrap>
                                                            {topic.status === 'draft' && <Button size="small" type="primary" onClick={() => onStatusChange(topic.id, 'approved')}>批准</Button>}
                                                            {topic.status === 'approved' && <Button size="small" type="primary" onClick={() => onStatusChange(topic.id, 'in_progress')}>开始创作</Button>}
                                                            {topic.status === 'in_progress' && <Button size="small" type="primary" onClick={() => onStatusChange(topic.id, 'completed')}>完成</Button>}
                                                            <Button size="small" danger onClick={() => onDelete(topic.id, topic.title)}>删除</Button>
                                                        </Space>
                                                    </div>
                                                </Card>
                                            </Col>
                                        ))}
                                    </Row>
                                )}
                            </Spin>
                        ),
                    },
                    {
                        key: 'history',
                        label: (
                            <Space size={6}>
                                <HistoryOutlined />
                                <span>历史选题</span>
                            </Space>
                        ),
                        children: (
                            <div>
                                <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <Space>
                                        <Text type="secondary">来源筛选：</Text>
                                        <Select
                                            value={historySource}
                                            onChange={(v) => onHistorySourceChange(v as TopicSource | '')}
                                            style={{ width: 180 }}
                                            allowClear
                                            placeholder="全部来源"
                                            options={HISTORY_SOURCE_OPTIONS as unknown as { value: TopicSource | ''; label: string }[]}
                                        />
                                    </Space>
                                    <Button type="link" onClick={onReloadHistory} loading={historyLoading}>刷新</Button>
                                </div>
                                <Spin spinning={historyLoading}>
                                    {historyTopics.length === 0 && !historyLoading ? (
                                        <Empty description="暂无历史选题" style={{ marginTop: 60 }} />
                                    ) : (
                                        <List
                                            dataSource={historyTopics}
                                            renderItem={(topic) => (
                                                <List.Item
                                                    key={topic.id}
                                                    actions={[
                                                        <Button
                                                            key="reuse"
                                                            size="small"
                                                            type="link"
                                                            icon={<RocketOutlined />}
                                                            onClick={() => onAdoptTopic(topic)}
                                                        >
                                                            复用此选题
                                                        </Button>,
                                                    ]}
                                                >
                                                    <List.Item.Meta
                                                        avatar={<Avatar shape="square" size={48} icon={<HistoryOutlined />} />}
                                                        title={
                                                            <Space size={8}>
                                                                <Text ellipsis style={{ maxWidth: 360 }}>{topic.title}</Text>
                                                                <Tag color={TRAFFIC_COLOR_MAP[topic.trafficLevel]}>{TRAFFIC_LABEL_MAP[topic.trafficLevel]}</Tag>
                                                                <Tag color={STATUS_COLOR_MAP[topic.status]}>{STATUS_LABEL_MAP[topic.status]}</Tag>
                                                                {topic.source && (
                                                                    <Tag color="purple">
                                                                        {topic.source === 'ai_recommend' ? 'AI 推荐' : topic.source === 'data_insight' ? '数据洞察' : '手动'}
                                                                    </Tag>
                                                                )}
                                                            </Space>
                                                        }
                                                        description={
                                                            <Space direction="vertical" size={2} style={{ width: '100%' }}>
                                                                <Text type="secondary" ellipsis style={{ maxWidth: 600, fontSize: 12 }}>
                                                                    {topic.description || '(无描述)'}
                                                                </Text>
                                                                <Space size={12} style={{ fontSize: 11 }}>
                                                                    <Text type="secondary">{platformLabel(topic.platform)}</Text>
                                                                    <Text type="secondary">{dayjs(topic.createdAt).format('YYYY-MM-DD HH:mm')}</Text>
                                                                </Space>
                                                            </Space>
                                                        }
                                                    />
                                                </List.Item>
                                            )}
                                        />
                                    )}
                                </Spin>
                            </div>
                        ),
                    },
                ]}
            />
        </Card>
    );
};

export default TopicTabsCard;
