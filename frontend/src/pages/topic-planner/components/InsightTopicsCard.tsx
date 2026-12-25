/**
 * 选题规划页 - 数据驱动建议卡片。
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 浅色基底（米白渐变 #faf9f7 → #f5f3ef），无边框设计
 *   2. 卡片采用 1px 透明边框 + 柔和阴影，呼应「内容深度融合」
 *   3. 关键数据（预期播放）使用青绿强调色 #52a88e（灰度调和）
 *
 * 数据来源：useTopics.loadInsightTopics（GET /api/topics/insight）
 */

import React from 'react';
import { Button, Card, Col, Empty, Row, Space, Spin, Tag, Tooltip, Typography } from 'antd';
import { EyeOutlined, RiseOutlined, RocketOutlined } from '@ant-design/icons';
import type { Topic } from '@/types/closed-loop';
import { TRAFFIC_COLOR_MAP, TRAFFIC_LABEL_MAP, platformLabel } from '../constants';

const { Title, Text, Paragraph } = Typography;

interface InsightTopicsCardProps {
    topics: Topic[];
    loading: boolean;
    onRefresh: () => void;
    onAdopt: (topic: Topic) => void;
}

const InsightTopicsCard: React.FC<InsightTopicsCardProps> = ({
    topics,
    loading,
    onRefresh,
    onAdopt,
}) => {
    return (
        <Card
            style={{
                marginBottom: 24,
                borderRadius: 12,
                border: 'none',
                boxShadow: '0 1px 3px rgba(26,26,30,0.04)',
                background: 'linear-gradient(135deg, #faf9f7 0%, #f5f3ef 100%)',
            }}
            title={
                <Text strong>
                    <RiseOutlined style={{ marginRight: 8, color: '#52a88e' }} />
                    数据驱动建议
                    <Text type="secondary" style={{ marginLeft: 8, fontSize: 12, fontWeight: 'normal' }}>
                        基于发布数据洞察自动生成，每 6 小时更新
                    </Text>
                </Text>
            }
            extra={<Button type="link" onClick={onRefresh} loading={loading}>刷新</Button>}
        >
            <Spin spinning={loading}>
                {topics.length === 0 && !loading ? (
                    <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description="暂无数据驱动建议，系统会基于发布数据自动生成选题洞察"
                        style={{ padding: '24px 0' }}
                    />
                ) : (
                    <Row gutter={[16, 16]}>
                        {topics.map((topic) => (
                            <Col xs={24} sm={12} lg={8} key={topic.id}>
                                <Card
                                    hoverable
                                    size="small"
                                    style={{
                                        borderRadius: 10,
                                        background: 'rgba(250, 249, 247, 0.85)',
                                        height: '100%',
                                        boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
                                    }}
                                    styles={{ body: { padding: 16 } }}
                                >
                                    <div style={{
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        alignItems: 'flex-start',
                                        marginBottom: 8,
                                    }}>
                                        <Tag color="green" style={{ borderRadius: 4 }}>
                                            <EyeOutlined style={{ marginRight: 4 }} />
                                            数据洞察
                                        </Tag>
                                        <Tag color={TRAFFIC_COLOR_MAP[topic.trafficLevel]}>
                                            {TRAFFIC_LABEL_MAP[topic.trafficLevel]}
                                        </Tag>
                                    </div>

                                    <Title level={5} style={{ marginBottom: 6, lineHeight: 1.4, fontSize: 15 }}>
                                        {topic.title}
                                    </Title>
                                    <Paragraph type="secondary" ellipsis={{ rows: 2 }} style={{ marginBottom: 8, fontSize: 12 }}>
                                        {topic.description}
                                    </Paragraph>

                                    {topic.insightMeta && (
                                        <div style={{
                                            marginBottom: 8,
                                            padding: '6px 8px',
                                            background: 'rgba(82, 168, 142, 0.06)',
                                            borderRadius: 6,
                                            fontSize: 11,
                                        }}>
                                            {topic.insightMeta.sourceContentTitle && (
                                                <Text type="secondary" style={{ fontSize: 11, display: 'block' }}>
                                                    来源：{topic.insightMeta.sourceContentTitle}
                                                </Text>
                                            )}
                                            {topic.insightMeta.expectedPlays !== undefined && topic.insightMeta.expectedPlays > 0 && (
                                                <Text type="secondary" style={{ fontSize: 11 }}>
                                                    预期播放：
                                                    <Text strong style={{ color: '#52a88e', fontSize: 11 }}>
                                                        {topic.insightMeta.expectedPlays.toLocaleString()}
                                                    </Text>
                                                </Text>
                                            )}
                                            {topic.insightMeta.insightReason && (
                                                <Tooltip title={topic.insightMeta.insightReason}>
                                                    <Text type="secondary" ellipsis style={{ fontSize: 11, display: 'block', marginTop: 2 }}>
                                                        {topic.insightMeta.insightReason}
                                                    </Text>
                                                </Tooltip>
                                            )}
                                        </div>
                                    )}

                                    <div style={{ marginBottom: 8 }}>
                                        <Space size={[4, 4]} wrap>
                                            {topic.keywords?.slice(0, 4).map((kw) => (
                                                <Tag key={kw} style={{ fontSize: 11, borderRadius: 4 }}>{kw}</Tag>
                                            ))}
                                        </Space>
                                    </div>

                                    <div style={{
                                        borderTop: '1px solid rgba(26,26,30,0.04)',
                                        paddingTop: 10,
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        alignItems: 'center',
                                    }}>
                                        <Text type="secondary" style={{ fontSize: 11 }}>
                                            {platformLabel(topic.platform)}
                                        </Text>
                                        <Button
                                            size="small"
                                            type="primary"
                                            icon={<RocketOutlined />}
                                            onClick={() => onAdopt(topic)}
                                            style={{ borderRadius: 6 }}
                                        >
                                            采用此选题
                                        </Button>
                                    </div>
                                </Card>
                            </Col>
                        ))}
                    </Row>
                )}
            </Spin>
        </Card>
    );
};

export default InsightTopicsCard;
