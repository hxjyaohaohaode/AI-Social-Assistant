import React, { useEffect, useState } from 'react';
import { App, Row, Col, Card, Statistic, Spin } from 'antd';
import {
  FileTextOutlined,
  TeamOutlined,
  SendOutlined,
  RiseOutlined,
} from '@ant-design/icons';
import { getOverview } from '@/services/analytics';
import { parseOr, dashboardOverviewSchema } from '@/utils/schema-guard';
import type { DashboardOverview } from '@/types/dashboard';

const ReportSummaryCards: React.FC = () => {
  const { message } = App.useApp();

  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchOverview = async () => {
      try {
        const result = await getOverview();
        // P0-09: getOverview 返回 AnalyticsResult<DashboardOverview>，需解包 .data.data
        // M-03: 运行时 schema 校验，字段缺失/类型异常时进入稳定空态而非渲染 NaN
        const parsed = parseOr(dashboardOverviewSchema, result.data?.data, null, 'dashboard/overview');
        setOverview(parsed);
        if (!parsed) message.warning('汇总数据格式异常，已展示空态');
      } catch {
        message.error('获取汇总数据失败');
      } finally {
        setLoading(false);
      }
    };
    fetchOverview();
  }, []);

  if (loading) {
    return (
      <Row gutter={[16, 16]}>
        {Array.from({ length: 6 }).map((_, i) => (
          <Col xs={12} sm={8} md={4} key={i}>
            <Card><Spin /></Card>
          </Col>
        ))}
      </Row>
    );
  }

  if (!overview) return null;

  return (
    <Row gutter={[16, 16]}>
      <Col xs={12} sm={8} md={4}>
        <Card>
          <Statistic title="总内容" value={overview.totalContents} prefix={React.createElement(FileTextOutlined)} valueStyle={{ color: 'var(--accent-blue)' }} />
        </Card>
      </Col>
      <Col xs={12} sm={8} md={4}>
        <Card>
          <Statistic title="总账号" value={overview.totalAccounts} prefix={React.createElement(TeamOutlined)} valueStyle={{ color: 'var(--accent-green)' }} />
        </Card>
      </Col>
      <Col xs={12} sm={8} md={4}>
        <Card>
          <Statistic title="总发布" value={overview.totalPublishRecords} prefix={React.createElement(SendOutlined)} valueStyle={{ color: 'var(--accent-purple)' }} />
        </Card>
      </Col>
      <Col xs={12} sm={8} md={4}>
        <Card>
          <Statistic title="已发布" value={overview.publishedRecords} prefix={React.createElement(SendOutlined)} valueStyle={{ color: 'var(--accent-amber)' }} />
        </Card>
      </Col>
      <Col xs={12} sm={8} md={4}>
        <Card>
          <Statistic title="互动率" value={+(overview.avgEngagementRate * 100).toFixed(1)} suffix="%" prefix={React.createElement(RiseOutlined)} valueStyle={{ color: 'var(--accent-cyan)' }} />
        </Card>
      </Col>
      <Col xs={12} sm={8} md={4}>
        <Card>
          <Statistic title="活跃账号" value={overview.activeAccounts} prefix={React.createElement(TeamOutlined)} valueStyle={{ color: 'var(--accent-red)' }} />
        </Card>
      </Col>
    </Row>
  );
};

export default ReportSummaryCards;
