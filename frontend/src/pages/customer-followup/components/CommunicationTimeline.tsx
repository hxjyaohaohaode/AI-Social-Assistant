/**
 * CommunicationTimeline —— 客户详情页右栏：沟通历史时间线
 *
 * 设计意图：
 *   - 非对称构图右栏（65%），承载客户的全部沟通记录
 *   - 空状态提供「添加第一条」入口；非空状态用 Timeline 倒序展示
 *   - 渠道图标 / 方向 Tag / AI 生成标记，信息密度适中
 *   - 浅色基底 + 无边框（规范 2.1 + 7.1）
 *   - Lucide SVG 图标（规范 5.2），无 Emoji
 *
 * 从 customer-detail.tsx 抽离以满足 ≤300 行约束。
 *
 * 信息时效：截至 2026-07-19
 */
import React from 'react';
import { Card, Timeline, Tag, Empty, Button, Typography, Space } from 'antd';
import Icon from '@/components/Icon';
import type { IconName } from '@/components/Icon';
import type { CommunicationRecord, CommunicationChannel } from '@/types/customer-followup';
import { channelConfig } from '../constants';

const { Text, Paragraph } = Typography;

export interface CommunicationTimelineProps {
    communications: CommunicationRecord[];
    /** 空状态点击「添加第一条沟通记录」回调 */
    onAddFirst: () => void;
}

/**
 * 将 channelConfig.icon（string）安全转为 IconName。
 * channelConfig 中的 icon 值均为有效 Lucide 图标名，断言安全。
 */
const resolveChannelIcon = (channel: CommunicationChannel): IconName =>
    channelConfig[channel].icon as IconName;

const CommunicationTimeline: React.FC<CommunicationTimelineProps> = ({
    communications,
    onAddFirst,
}) => {
    /** 空状态：引导用户添加第一条记录 */
    if (communications.length === 0) {
        return (
            <Card
                style={{
                    borderRadius: 12,
                    border: 'none',
                    boxShadow: '0 1px 3px rgba(26,26,30,0.04)',
                }}
                title={
                    <Space>
                        <Icon name="MessageSquare" size={14} />
                        <span>沟通历史</span>
                    </Space>
                }
            >
                <Empty description="还没有沟通记录">
                    <Button
                        type="primary"
                        icon={<Icon name="Plus" size={14} />}
                        onClick={onAddFirst}
                    >
                        添加第一条沟通记录
                    </Button>
                </Empty>
            </Card>
        );
    }

    /** 倒序展示：最新记录在前 */
    const sorted = [...communications].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );

    const items = sorted.map((record) => {
        const channel = channelConfig[record.channel];
        const isInbound = record.direction === 'inbound';
        return {
            dot: (
                <Icon
                    name={resolveChannelIcon(record.channel)}
                    size={14}
                    color="#4A6FA5"
                />
            ),
            children: (
                <div>
                    <Space size={6} wrap style={{ marginBottom: 4 }}>
                        <Text strong>{channel.label}</Text>
                        <Tag
                            color={isInbound ? '#3D7A6E' : '#4A6FA5'}
                            style={{ borderRadius: 4, marginRight: 0 }}
                        >
                            {isInbound ? '呼入' : '呼出'}
                        </Tag>
                        {record.aiGenerated && (
                            <Tag
                                color="#9B6DD1"
                                style={{ borderRadius: 4, marginRight: 0 }}
                            >
                                <Icon
                                    name="Sparkles"
                                    size={10}
                                    style={{ marginRight: 2, verticalAlign: 'middle' }}
                                />
                                AI
                            </Tag>
                        )}
                    </Space>
                    <Paragraph style={{ marginBottom: 4, fontSize: 13 }}>
                        {record.content}
                    </Paragraph>
                    <Text type="secondary" style={{ fontSize: 11 }}>
                        {new Date(record.createdAt).toLocaleString('zh-CN')}
                    </Text>
                </div>
            ),
        };
    });

    return (
        <Card
            style={{
                borderRadius: 12,
                border: 'none',
                boxShadow: '0 1px 3px rgba(26,26,30,0.04)',
            }}
            title={
                <Space>
                    <Icon name="MessageSquare" size={14} />
                    <span>沟通历史（{communications.length}）</span>
                </Space>
            }
        >
            <Timeline items={items} />
        </Card>
    );
};

export default CommunicationTimeline;
