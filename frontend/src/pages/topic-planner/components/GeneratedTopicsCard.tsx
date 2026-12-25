/**
 * 选题规划页 - AI 智能选题卡片（基于热点生成）。
 *
 * 设计意图：
 *   展示「基于热点生成」的选题建议。卡片采用暖橙色调 #e8a838 作为强调色
 *   （灰度调和），呼应"灵感 / 智能"语义，并避免 AI 味渐变。
 *
 * 数据来源：generateTopicsFromHotspots 返回结果
 */

import React from 'react';
import { Button, Card, Col, Row, Space, Tag, Typography } from 'antd';
import { RocketOutlined, ThunderboltOutlined } from '@ant-design/icons';
import type { Topic } from '@/types/closed-loop';
import { TRAFFIC_COLOR_MAP, TRAFFIC_LABEL_MAP, platformLabel } from '../constants';

const { Title, Text, Paragraph } = Typography;

interface GeneratedTopicsCardProps {
    topics: Topic[];
    onAdopt: (topic: Topic) => void;
    onClear: () => void;
}

const GeneratedTopicsCard: React.FC<GeneratedTopicsCardProps> = ({
    topics,
    onAdopt,
    onClear,
}) => {
    if (topics.length === 0) return null;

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
                    <ThunderboltOutlined style={{ marginRight: 8, color: '#e8a838' }} />
                    AI 智能选题
                    <Text type="secondary" style={{ marginLeft: 8, fontSize: 12, fontWeight: 'normal' }}>
                        基于采集热点生成，每个选题包含标题/角度/平台/预期效果/参考
                    </Text>
                </Text>
            }
            extra={<Button type="link" onClick={onClear}>清空</Button>}
        >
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
                                <Tag color="orange" style={{ borderRadius: 4 }}>
                                    <ThunderboltOutlined style={{ marginRight: 4 }} />
                                    AI 智能选题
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
                            {topic.differentiation && (
                                <div style={{
                                    marginBottom: 8,
                                    padding: '6px 8px',
                                    background: 'rgba(232, 168, 56, 0.06)',
                                    borderRadius: 6,
                                    fontSize: 11,
                                }}>
                                    <Text type="secondary" style={{ fontSize: 11 }}>切入角度：</Text>
                                    <Text style={{ fontSize: 11 }}>{topic.differentiation}</Text>
                                </div>
                            )}
                            {topic.aiReason && (
                                <div style={{ marginBottom: 8, fontSize: 11 }}>
                                    <Text type="secondary" style={{ fontSize: 11 }}>预期效果：</Text>
                                    <Text style={{ fontSize: 11, color: '#4a6fa5' }}>{topic.aiReason}</Text>
                                </div>
                            )}
                            {topic.insightMeta?.insightReason && (
                                <div style={{ marginBottom: 8, fontSize: 11 }}>
                                    <Text type="secondary" style={{ fontSize: 11 }}>参考：</Text>
                                    <Text style={{ fontSize: 11 }}>{topic.insightMeta.insightReason}</Text>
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
        </Card>
    );
};

export default GeneratedTopicsCard;
