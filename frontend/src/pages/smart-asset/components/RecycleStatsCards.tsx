/**
 * 智能素材库回收站页 — 顶部统计卡片组。
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 钩子层信息：三栏统计卡（总数 / 即将过期 / 已过期）
 *   2. 错落布局：三等分网格，但视觉重量通过色彩饱和度差异区分（第三章 3.3）
 *   3. 玻璃质感 + 语义色叠加（第四章 4.2 / 第二章 2.5）
 *
 * 信息时效：截至 2026-07-23
 */
import React from 'react';
import { Col, Row, Space, Typography } from 'antd';

const { Text, Title } = Typography;

/** 回收站统计数据结构 */
export interface RecycleStats {
    total: number;
    expiringSoon: number;
    expired: number;
}

/** RecycleStatsCards 组件 Props */
export interface RecycleStatsCardsProps {
    stats: RecycleStats;
}

/** 单个统计卡（内部子组件，不导出） */
const StatCard: React.FC<{
    label: string;
    value: number;
    valueColor: string;
    background: string;
    hint: string;
}> = ({ label, value, valueColor, background, hint }) => (
    <Col xs={24} sm={8}>
        <div
            style={{
                padding: '16px 20px',
                background,
                borderRadius: 14,
                boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
            }}
        >
            <Space direction="vertical" size={0}>
                <Text type="secondary" style={{ fontSize: 12 }}>
                    {label}
                </Text>
                <Title level={3} style={{ margin: 0, color: valueColor }}>
                    {value}
                </Title>
                <Text type="secondary" style={{ fontSize: 11 }}>
                    {hint}
                </Text>
            </Space>
        </div>
    </Col>
);

/** 回收站顶部统计卡组件 */
const RecycleStatsCards: React.FC<RecycleStatsCardsProps> = ({ stats }) => {
    return (
        <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
            <StatCard
                label="回收站总数"
                value={stats.total}
                valueColor="#4A6FA5"
                background="rgba(74, 111, 165, 0.06)"
                hint="项素材待处理"
            />
            <StatCard
                label="即将过期"
                value={stats.expiringSoon}
                valueColor="#8B6210"
                background="rgba(139, 98, 16, 0.06)"
                hint="3 天内到期，建议尽快处理"
            />
            <StatCard
                label="已过期"
                value={stats.expired}
                valueColor="#C73E3E"
                background="rgba(199, 62, 62, 0.06)"
                hint="等待后端定时任务清理"
            />
        </Row>
    );
};

export default RecycleStatsCards;
