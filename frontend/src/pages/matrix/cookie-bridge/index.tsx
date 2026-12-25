/**
 * Cookie 桥接层管理页 — 矩阵账号的数据校准/降级通道管理中心。
 *
 * 设计意图（与后端 CookieBridgeModule 完全对齐）：
 *   1. 概览 Tab：Cookie 状态分布 / 近 24h 事件统计 / 降级触发次数 / 校准告警次数
 *   2. Cookie 会话 Tab：Cookie 记录列表 + 扫码登录 + 状态刷新 + 注销/删除
 *   3. 事件日志 Tab：全量事件流查询（类型/严重级别/平台/时间范围过滤）
 *   4. 校准记录 Tab：OAuth vs Cookie 数据校准结果与差异详情
 *   5. 降级追踪 Tab：Cookie 桥接层处理的发布任务记录（OAuth 失败 → Cookie 降级）
 *   6. 反爬基础设施 Tab：CDP 浏览器/代理池/缓存/爬取控制/滑块验证码 只读配置面板
 *
 * 设计规范遵循：
 *   - 浅色基底 + 微渐变 + 无边框容器
 *   - 非对称构图 + Bento Grid
 *   - 多质感搭配（纸张 + 玻璃 + 极简扁平）
 *   - Spring 动效 + 渐进式入场
 *   - WCAG AA 对比度
 *
 * 信息时效：截至 2026-07-27
 */
import React, { useState } from 'react';
import { Button, Card, Space, Tabs, Tag, Tooltip } from 'antd';
import {
  AlertOutlined,
  ApiOutlined,
  DashboardOutlined,
  QrcodeOutlined,
  ReloadOutlined,
  SyncOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import CalibrationsTab from './CalibrationsTab';
import CookiesTab from './CookiesTab';
import EventsTab from './EventsTab';
import InfrastructureTab from './InfrastructureTab';
import OverviewTab from './OverviewTab';
import PublishRecordsTab from './PublishRecordsTab';
import { useCookieBridgeMetrics } from './hooks';

const CookieBridgePage: React.FC = () => {
  const [activeTab, setActiveTab] = useState('overview');

  // 概览数据 + 桥接层状态/健康（30s 自动轮询）
  const { metrics, metricsLoading, bridgeState, bridgeHealth, fetchMetrics } = useCookieBridgeMetrics();

  // -------------------- 渲染 --------------------

  return (
    <div className="page-container">
      <Card
        title={
          <Space>
            <span className="title-fade-in">Cookie 桥接层管理</span>
            {bridgeHealth && (
              <Tag color={bridgeHealth.success ? 'success' : 'error'}>
                {bridgeHealth.success ? 'Python 子系统在线' : 'Python 子系统离线'}
              </Tag>
            )}
            {bridgeState && (
              <Tooltip title={`熔断失败计数: ${bridgeState.circuitBreaker.failureCount}`}>
                <Tag color={bridgeState.circuitBreaker.state === 'closed' ? 'success' : 'warning'}>
                  熔断器: {bridgeState.circuitBreaker.state}
                </Tag>
              </Tooltip>
            )}
            {bridgeState && bridgeState.spawnRunner.runningCount > 0 && (
              <Tag color="processing">spawn 通道运行中: {bridgeState.spawnRunner.runningCount}</Tag>
            )}
          </Space>
        }
        extra={
          <Space>
            <Button
              icon={React.createElement(ReloadOutlined)}
              onClick={fetchMetrics}
              loading={metricsLoading}
            >
              刷新概览
            </Button>
          </Space>
        }
      >
        <Tabs
          activeKey={activeTab}
          onChange={setActiveTab}
          items={[
            { key: 'overview', label: '概览', icon: React.createElement(DashboardOutlined), children: <OverviewTab metrics={metrics} loading={metricsLoading} /> },
            { key: 'cookies', label: 'Cookie 会话', icon: React.createElement(QrcodeOutlined), children: <CookiesTab /> },
            { key: 'events', label: '事件日志', icon: React.createElement(AlertOutlined), children: <EventsTab /> },
            { key: 'calibrations', label: '校准记录', icon: React.createElement(SyncOutlined), children: <CalibrationsTab /> },
            { key: 'publish-records', label: '降级追踪', icon: React.createElement(ThunderboltOutlined), children: <PublishRecordsTab /> },
            { key: 'infrastructure', label: '反爬基础设施', icon: React.createElement(ApiOutlined), children: <InfrastructureTab bridgeHealth={bridgeHealth} /> },
          ]}
        />
      </Card>
    </div>
  );
};

export default CookieBridgePage;