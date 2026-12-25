/**
 * Tab 1: 概览 — Cookie 状态分布 / 近 24h 事件统计 / 降级触发次数 / 校准告警次数。
 *
 * 数据由主页面（index.tsx）通过 useCookieBridgeMetrics 拉取后以 props 注入。
 */
import React from 'react';
import { Card, Col, Empty, Progress, Row, Space, Spin, Statistic, Tag, Typography } from 'antd';
import { AlertOutlined, ApiOutlined, CheckCircleOutlined, ThunderboltOutlined } from '@ant-design/icons';
import TypeWriter from '@/components/TypeWriter';
import type {
  CookieMetrics,
  CookiePlatform,
  CookiePublishSource,
  CookieStatus,
  EventSeverity,
} from '@/services/cookie-bridge';
import {
  COOKIE_STATUS_COLOR,
  COOKIE_STATUS_LABEL,
  EVENT_SEVERITY_COLOR,
  EVENT_SEVERITY_LABEL,
  PLATFORM_COLOR,
  PLATFORM_LABEL,
  PUBLISH_SOURCE_COLOR,
  PUBLISH_SOURCE_LABEL,
} from './constants';

const { Text } = Typography;

const OverviewTab: React.FC<{ metrics: CookieMetrics | null; loading: boolean }> = ({ metrics, loading }) => {
  if (loading && !metrics) {
    return (
      <div style={{ textAlign: 'center', padding: 48 }}>
        <Spin size="large" />
      </div>
    );
  }

  if (!metrics) {
    return <Empty description="暂无指标数据" />;
  }

  const totalCookies = metrics.cookies.total || 0;
  const validPct = totalCookies > 0 ? (metrics.cookies.byStatus.valid / totalCookies) * 100 : 0;
  const fallbackRate = metrics.publishRecords.last24h.total > 0
    ? ((metrics.publishRecords.last24h.bySource.cookie + metrics.publishRecords.last24h.bySource.cookie_only)
        / metrics.publishRecords.last24h.total) * 100
    : 0;

  return (
    <div>
      <Row gutter={[16, 16]}>
        <Col xs={12} sm={6}>
          <Card>
            <Statistic
              title={<TypeWriter text="Cookie 总数" speed={40} />}
              value={totalCookies}
              prefix={React.createElement(ApiOutlined)}
            />
            <Progress
              percent={validPct}
              size="small"
              status="success"
              format={(pct) => `${pct?.toFixed(1)}% 有效`}
              style={{ marginTop: 8 }}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card>
            <Statistic
              title={<TypeWriter text="近24h 降级触发" speed={40} delay={100} />}
              value={metrics.events.last24h.fallbackTriggered}
              prefix={React.createElement(ThunderboltOutlined)}
              valueStyle={{ color: 'var(--warning-color)' }}
            />
            <Text type="secondary" style={{ fontSize: 12 }}>
              降级率 {fallbackRate.toFixed(1)}%
            </Text>
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card>
            <Statistic
              title={<TypeWriter text="近24h 校准差异告警" speed={40} delay={200} />}
              value={metrics.events.last24h.calibrationDivergent}
              prefix={React.createElement(AlertOutlined)}
              valueStyle={{ color: 'var(--error-color)' }}
            />
            <Text type="secondary" style={{ fontSize: 12 }}>
              共 {metrics.calibrations.last24h.total} 次校准
            </Text>
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card>
            <Statistic
              title={<TypeWriter text="近24h 发布成功" speed={40} delay={300} />}
              value={metrics.publishRecords.last24h.success}
              prefix={React.createElement(CheckCircleOutlined)}
              valueStyle={{ color: 'var(--success-color)' }}
            />
            <Text type="secondary" style={{ fontSize: 12 }}>
              失败 {metrics.publishRecords.last24h.failed} 次
            </Text>
          </Card>
        </Col>
      </Row>

      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} lg={12}>
          <Card title={<TypeWriter text="Cookie 状态分布" speed={30} delay={400} />} size="small">
            <Space direction="vertical" style={{ width: '100%' }}>
              {(Object.keys(metrics.cookies.byStatus) as CookieStatus[]).map((status) => {
                const count = metrics.cookies.byStatus[status];
                const pct = totalCookies > 0 ? (count / totalCookies) * 100 : 0;
                return (
                  <div key={status} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <Tag color={COOKIE_STATUS_COLOR[status]} style={{ width: 80, textAlign: 'center' }}>
                      {COOKIE_STATUS_LABEL[status]}
                    </Tag>
                    <Progress
                      percent={pct}
                      size="small"
                      format={() => `${count}`}
                      style={{ flex: 1, marginRight: 0 }}
                    />
                  </div>
                );
              })}
            </Space>
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card title={<TypeWriter text="Cookie 平台分布" speed={30} delay={500} />} size="small">
            <Space direction="vertical" style={{ width: '100%' }}>
              {Object.entries(metrics.cookies.byPlatform).map(([platform, count]) => (
                <div key={platform} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <Tag color={PLATFORM_COLOR[platform as CookiePlatform]} style={{ width: 80, textAlign: 'center' }}>
                    {PLATFORM_LABEL[platform as CookiePlatform] || platform}
                  </Tag>
                  <Progress
                    percent={totalCookies > 0 ? (count / totalCookies) * 100 : 0}
                    size="small"
                    format={() => `${count}`}
                    style={{ flex: 1, marginRight: 0 }}
                  />
                </div>
              ))}
              {Object.keys(metrics.cookies.byPlatform).length === 0 && (
                <Empty description="暂无 Cookie 记录" image={Empty.PRESENTED_IMAGE_SIMPLE} />
              )}
            </Space>
          </Card>
        </Col>
      </Row>

      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} lg={12}>
          <Card title={<TypeWriter text="近24h 事件严重级别分布" speed={30} delay={600} />} size="small">
            <Space direction="vertical" style={{ width: '100%' }}>
              {(Object.keys(metrics.events.last24h.bySeverity) as EventSeverity[]).map((severity) => {
                const count = metrics.events.last24h.bySeverity[severity];
                const total = metrics.events.last24h.total || 1;
                return (
                  <div key={severity} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <Tag color={EVENT_SEVERITY_COLOR[severity]} style={{ width: 80, textAlign: 'center' }}>
                      {EVENT_SEVERITY_LABEL[severity]}
                    </Tag>
                    <Progress
                      percent={(count / total) * 100}
                      size="small"
                      format={() => `${count}`}
                      status={severity === 'critical' || severity === 'error' ? 'exception' : severity === 'warning' ? 'active' : 'normal'}
                      style={{ flex: 1, marginRight: 0 }}
                    />
                  </div>
                );
              })}
            </Space>
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card title={<TypeWriter text="近24h 发布来源分布" speed={30} delay={700} />} size="small">
            <Space direction="vertical" style={{ width: '100%' }}>
              {(Object.keys(metrics.publishRecords.last24h.bySource) as CookiePublishSource[]).map((source) => {
                const count = metrics.publishRecords.last24h.bySource[source];
                const total = metrics.publishRecords.last24h.total || 1;
                return (
                  <div key={source} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <Tag color={PUBLISH_SOURCE_COLOR[source]} style={{ width: 120, textAlign: 'center' }}>
                      {PUBLISH_SOURCE_LABEL[source]}
                    </Tag>
                    <Progress
                      percent={(count / total) * 100}
                      size="small"
                      format={() => `${count}`}
                      style={{ flex: 1, marginRight: 0 }}
                    />
                  </div>
                );
              })}
              {metrics.publishRecords.last24h.total === 0 && (
                <Empty description="近24h 无发布记录" image={Empty.PRESENTED_IMAGE_SIMPLE} />
              )}
            </Space>
          </Card>
        </Col>
      </Row>
    </div>
  );
};

export default OverviewTab;