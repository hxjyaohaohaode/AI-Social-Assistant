/**
 * CustomerInfoCard —— 客户详情页左栏：客户信息卡片
 *
 * 设计意图：
 *   - 非对称构图左栏，承载客户核心字段（姓名/阶段/平台/来源/联系方式/标签/创建时间）
 *   - 底部两个操作入口：添加沟通记录 / 追踪转化阶段
 *   - 浅色基底 + 无边框（规范 2.1 + 7.1）
 *   - Lucide SVG 图标（规范 5.2）
 *   - 标签使用浅色软色块，避免纯硬色（规范 2.2）
 *
 * 从 customer-detail.tsx 抽离以满足 ≤300 行约束。
 *
 * 信息时效：截至 2026-07-19
 */
import React from 'react';
import { Card, Button, Tag, Typography, Space, Descriptions } from 'antd';
import Icon from '@/components/Icon';
import type { Customer } from '@/types/customer-followup';
import { stageConfig } from '../constants';

const { Text } = Typography;

export interface CustomerInfoCardProps {
    customer: Customer;
    onAddCommunication: () => void;
    onTrackConversion: () => void;
}

const CustomerInfoCard: React.FC<CustomerInfoCardProps> = ({
    customer,
    onAddCommunication,
    onTrackConversion,
}) => {
    const stage = stageConfig[customer.stage];

    return (
        <Card
            style={{
                borderRadius: 12,
                border: 'none',
                boxShadow: '0 1px 3px rgba(26,26,30,0.04)',
            }}
            title={
                <Space>
                    <Icon name="User" size={14} />
                    <span>客户信息</span>
                </Space>
            }
        >
            <Descriptions column={1} size="small">
                <Descriptions.Item label="姓名">
                    <Text strong>{customer.name}</Text>
                </Descriptions.Item>
                <Descriptions.Item label="阶段">
                    <Tag color={stage.color} style={{ borderRadius: 4, marginRight: 0 }}>
                        {stage.label}
                    </Tag>
                </Descriptions.Item>
                <Descriptions.Item label="平台">
                    <Text>{customer.platform}</Text>
                </Descriptions.Item>
                <Descriptions.Item label="来源">
                    <Text type="secondary">{customer.source ?? '未知'}</Text>
                </Descriptions.Item>
                <Descriptions.Item label="联系方式">
                    <Text type="secondary">{customer.contactInfo ?? '未填写'}</Text>
                </Descriptions.Item>
                <Descriptions.Item label="标签">
                    {customer.tags.length > 0 ? (
                        <Space size={4} wrap>
                            {customer.tags.map((tag) => (
                                <Tag key={tag} style={{ borderRadius: 4, marginRight: 0 }}>
                                    {tag}
                                </Tag>
                            ))}
                        </Space>
                    ) : (
                        <Text type="secondary">无</Text>
                    )}
                </Descriptions.Item>
                <Descriptions.Item label="创建时间">
                    <Text type="secondary">
                        {new Date(customer.createdAt).toLocaleString('zh-CN')}
                    </Text>
                </Descriptions.Item>
            </Descriptions>

            <div
                style={{
                    marginTop: 16,
                    paddingTop: 12,
                    borderTop: '1px solid rgba(26,26,30,0.06)',
                    display: 'flex',
                    gap: 8,
                    flexWrap: 'wrap',
                }}
            >
                <Button
                    type="primary"
                    icon={<Icon name="Plus" size={14} />}
                    onClick={onAddCommunication}
                >
                    添加沟通
                </Button>
                <Button
                    icon={<Icon name="TrendingUp" size={14} />}
                    onClick={onTrackConversion}
                >
                    追踪转化
                </Button>
            </div>
        </Card>
    );
};

export default CustomerInfoCard;
