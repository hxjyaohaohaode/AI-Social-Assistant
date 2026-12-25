/**
 * 选题规划页 - AI 智能推荐表单卡片。
 *
 * 设计意图：
 *   提供平台/行业/受众/数量四个输入项，调用 recommendTopics 接口生成选题。
 *   表单采用响应式栅格（xs/sm/md），保证移动端可单手操作。
 *
 * 后端接口：POST /api/topics/recommend
 */

import React from 'react';
import { Button, Card, Col, Input, InputNumber, Row, Select, Typography } from 'antd';
import { BulbOutlined } from '@ant-design/icons';
import { PLATFORM_OPTIONS } from '../constants';

const { Text } = Typography;

/** 推荐表单值 */
export interface RecommendFormValue {
    platform: string;
    industry: string;
    targetAudience: string;
    count: number;
}

interface AIRecommendCardProps {
    form: RecommendFormValue;
    onFormChange: (next: RecommendFormValue) => void;
    onRecommend: () => void;
    recommending: boolean;
}

const AIRecommendCard: React.FC<AIRecommendCardProps> = ({
    form,
    onFormChange,
    onRecommend,
    recommending,
}) => {
    return (
        <Card
            style={{
                marginBottom: 24,
                borderRadius: 12,
                border: 'none',
                boxShadow: '0 1px 3px rgba(26,26,30,0.04)',
            }}
            title={<Text strong><BulbOutlined style={{ marginRight: 8 }} />AI 智能推荐</Text>}
        >
            <Row gutter={[16, 16]} align="bottom">
                <Col xs={24} sm={12} md={6}>
                    <Text type="secondary" style={{ display: 'block', marginBottom: 6 }}>目标平台</Text>
                    <Select
                        value={form.platform}
                        onChange={(v) => onFormChange({ ...form, platform: v })}
                        options={PLATFORM_OPTIONS as unknown as { value: string; label: string }[]}
                        style={{ width: '100%' }}
                    />
                </Col>
                <Col xs={24} sm={12} md={6}>
                    <Text type="secondary" style={{ display: 'block', marginBottom: 6 }}>行业领域</Text>
                    <Input
                        placeholder="如：美妆、教育、科技"
                        value={form.industry}
                        onChange={(e) => onFormChange({ ...form, industry: e.target.value })}
                    />
                </Col>
                <Col xs={24} sm={12} md={6}>
                    <Text type="secondary" style={{ display: 'block', marginBottom: 6 }}>目标受众</Text>
                    <Input
                        placeholder="如：25-35岁女性白领"
                        value={form.targetAudience}
                        onChange={(e) => onFormChange({ ...form, targetAudience: e.target.value })}
                    />
                </Col>
                <Col xs={24} sm={12} md={4}>
                    <Text type="secondary" style={{ display: 'block', marginBottom: 6 }}>推荐数量</Text>
                    <InputNumber
                        min={1}
                        max={10}
                        value={form.count}
                        onChange={(v) => onFormChange({ ...form, count: v || 5 })}
                        style={{ width: '100%' }}
                    />
                </Col>
                <Col xs={24} md={2}>
                    <Button
                        type="primary"
                        onClick={onRecommend}
                        loading={recommending}
                        style={{ width: '100%', borderRadius: 8 }}
                    >
                        {recommending ? '推荐中' : '智能推荐'}
                    </Button>
                </Col>
            </Row>
        </Card>
    );
};

export default AIRecommendCard;
