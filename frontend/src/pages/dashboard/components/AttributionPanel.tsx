import React, { useEffect, useMemo, useState } from 'react';
import { Card, Row, Col, Empty, Spin, Typography, Table, Tooltip } from 'antd';
import {
  EyeOutlined,
  AimOutlined,
  UserAddOutlined,
  CheckCircleOutlined,
  DollarOutlined,
  RiseOutlined,
} from '@ant-design/icons';
import { getAttributionSummary } from '@/services/analytics';
import type { AttributionSummaryData } from '@/types/dashboard';
import { buildAttributionColumns } from './attributionColumns';

const { Text } = Typography;

interface AttributionPanelProps {
  refreshTick?: number;
}

/**
 * Task 17.1: 归因分析汇总面板
 *
 * 设计意图：展示归因系统的核心指标和高表现内容，量化每条内容的实际贡献。
 *   - 顶部：6 个汇总指标卡片（曝光/点击/线索/转化/成本/收入）
 *   - 中部：3 个核心比率卡片（ROI/CTR/转化率）
 *   - 底部：Top 10 表现内容表格
 *
 * 数据来源：后端 AttributionService.getOverview() 返回归因系统真实数据，
 *   包括 impression/click/lead/conversion 各层级指标。
 */
const AttributionPanel: React.FC<AttributionPanelProps> = ({ refreshTick }) => {
  const [data, setData] = useState<AttributionSummaryData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      try {
        const result = await getAttributionSummary();
        setData(result.data ?? null);
      } catch {
        setData(null);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, [refreshTick]);

  /** 顶部 6 个汇总指标卡片 */
  const summaryCards = useMemo(() => {
    const ov = data?.overview ?? {
      totalImpressions: 0,
      totalClicks: 0,
      totalLeads: 0,
      totalConversions: 0,
      totalCost: 0,
      totalRevenue: 0,
      overallRoi: 0,
      avgCtr: 0,
      avgConversionRate: 0,
    };
    return [
      { title: '总曝光', value: ov.totalImpressions, icon: <EyeOutlined />, color: 'var(--accent-blue, #4a6fa5)', formatter: (v: number) => v.toLocaleString() },
      { title: '总点击', value: ov.totalClicks, icon: <AimOutlined />, color: 'var(--accent-purple, #8b5cf6)', formatter: (v: number) => v.toLocaleString() },
      { title: '总线索', value: ov.totalLeads, icon: <UserAddOutlined />, color: 'var(--accent-amber, #e8a838)', formatter: (v: number) => v.toLocaleString() },
      { title: '总转化', value: ov.totalConversions, icon: <CheckCircleOutlined />, color: 'var(--accent-green, #3D7A6E)', formatter: (v: number) => v.toLocaleString() },
      { title: '总成本', value: ov.totalCost, icon: <DollarOutlined />, color: 'var(--accent-amber, #8B6210)', formatter: (v: number) => `¥${v.toLocaleString()}` },
      { title: '总收入', value: ov.totalRevenue, icon: <RiseOutlined />, color: 'var(--accent-green, #3D7A6E)', formatter: (v: number) => `¥${v.toLocaleString()}` },
    ];
  }, [data]);

  /** 中部 3 个核心比率卡片 */
  const ratioCards = useMemo(() => {
    const ov = data?.overview ?? { overallRoi: 0, avgCtr: 0, avgConversionRate: 0 };
    return [
      {
        title: '整体 ROI',
        value: ov.overallRoi,
        suffix: ':1',
        color: ov.overallRoi >= 1 ? 'var(--accent-green, #3D7A6E)' : 'var(--accent-coral, #C73E3E)',
        tooltip: '总收入 / 总成本，>1 表示盈利',
      },
      {
        title: '平均 CTR',
        value: ov.avgCtr,
        suffix: '',
        color: 'var(--accent-blue, #4A6FA5)',
        tooltip: '点击率 = 点击数 / 曝光数',
        isPercent: true,
      },
      {
        title: '平均转化率',
        value: ov.avgConversionRate,
        suffix: '',
        color: 'var(--accent-purple, #8b5cf6)',
        tooltip: '转化率 = 转化数 / 点击数',
        isPercent: true,
      },
    ];
  }, [data]);

  /** Top 表现内容表格列（定义抽离到 attributionColumns.tsx） */
  const columns = useMemo(() => buildAttributionColumns(), []);

  return (
    <Card title="归因分析汇总">
      <Spin spinning={loading}>
        {data ? (
          <>
            {/* 顶部：6 个汇总指标卡片 */}
            <Row gutter={[12, 12]} style={{ marginBottom: 12 }}>
              {summaryCards.map((card) => (
                <Col xs={12} sm={8} md={4} key={card.title}>
                  <div
                    style={{
                      padding: 12,
                      borderRadius: 10,
                      background: 'var(--card-bg, #F5F3EF)',
                      border: '1px solid var(--divider-color, #E8E7E3)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                      <span style={{ color: card.color, fontSize: 14 }}>{card.icon}</span>
                      <Text type="secondary" style={{ fontSize: 11 }}>{card.title}</Text>
                    </div>
                    <div style={{ fontSize: 18, fontWeight: 600, color: card.color }}>
                      {card.formatter(card.value)}
                    </div>
                  </div>
                </Col>
              ))}
            </Row>

            {/* 中部：3 个核心比率卡片 */}
            <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
              {ratioCards.map((card) => (
                <Col xs={24} sm={8} key={card.title}>
                  <Tooltip title={card.tooltip}>
                    <div
                      style={{
                        padding: 14,
                        borderRadius: 10,
                        background: 'var(--card-bg, #F5F3EF)',
                        border: '1px solid var(--divider-color, #E8E7E3)',
                        cursor: 'help',
                      }}
                    >
                      <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
                        {card.title}
                      </Text>
                      <div style={{ fontSize: 22, fontWeight: 600, color: card.color }}>
                        {card.isPercent
                          ? `${(card.value * 100).toFixed(2)}%`
                          : `${card.value.toFixed(2)}${card.suffix}`}
                      </div>
                    </div>
                  </Tooltip>
                </Col>
              ))}
            </Row>

            {/* 底部：Top 10 表现内容表格 */}
            <div style={{ marginTop: 8 }}>
              <Text strong style={{ display: 'block', marginBottom: 8 }}>
                高表现内容 Top {data.topPerformingContent.length}
              </Text>
              {data.topPerformingContent.length > 0 ? (
                <Table
                  rowKey="contentId"
                  columns={columns}
                  dataSource={data.topPerformingContent}
                  size="small"
                  pagination={false}
                  scroll={{ x: 600 }}
                />
              ) : (
                <Empty description="暂无高表现内容" image={Empty.PRESENTED_IMAGE_SIMPLE} />
              )}
            </div>
          </>
        ) : (
          <Empty description="暂无归因数据" style={{ padding: 40 }} />
        )}
      </Spin>
    </Card>
  );
};

export default AttributionPanel;
