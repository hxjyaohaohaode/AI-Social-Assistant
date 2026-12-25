import React from 'react';
import { Row, Col, Card, Statistic } from 'antd';
import {
  FileTextOutlined,
  TeamOutlined,
  SendOutlined,
  InteractionOutlined,
} from '@ant-design/icons';
import type { DashboardOverview } from '@/types/dashboard';

interface StatisticCardsProps {
  overview: DashboardOverview;
}

const StatisticCards: React.FC<StatisticCardsProps> = ({ overview }) => {
  const cards = [
    {
      title: '总内容数',
      value: overview.totalContents,
      suffix: <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>已发布 {overview.publishedContents}</span>,
      icon: React.createElement(FileTextOutlined),
      color: 'var(--accent-blue)',
    },
    {
      title: '总账号数',
      value: overview.totalAccounts,
      suffix: <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>活跃 {overview.activeAccounts}</span>,
      icon: React.createElement(TeamOutlined),
      color: 'var(--accent-green)',
    },
    {
      title: '总发布记录',
      value: overview.totalPublishRecords,
      suffix: <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>失败 {overview.failedRecords}</span>,
      icon: React.createElement(SendOutlined),
      color: 'var(--accent-purple)',
    },
    {
      title: '平均互动率',
      value: +(overview.avgEngagementRate * 100).toFixed(1),
      suffix: <span style={{ fontSize: 14 }}>%</span>,
      icon: React.createElement(InteractionOutlined),
      color: 'var(--accent-amber)',
    },
  ];

  return (
    <Row gutter={[16, 16]}>
      {cards.map((card) => (
        <Col xs={12} sm={12} md={6} key={card.title}>
          <Card className="statistic-card" hoverable>
            <Statistic
              title={card.title}
              value={card.value}
              prefix={card.icon}
              suffix={card.suffix}
              valueStyle={{ color: card.color, fontSize: 28 }}
            />
          </Card>
        </Col>
      ))}
    </Row>
  );
};

export default StatisticCards;
