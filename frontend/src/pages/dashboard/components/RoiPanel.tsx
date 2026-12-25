import React, { useEffect, useMemo, useState } from 'react';
import { Card, Row, Col, Empty, Spin, Typography, Tag, Tooltip } from 'antd';
import {
  DollarOutlined,
  RiseOutlined,
  FallOutlined,
  InfoCircleOutlined,
} from '@ant-design/icons';
import AutoChart from '@/components/charts/AutoChart';
import { echarts } from '@/lib/echartsSetup';
import { getRoi } from '@/services/analytics';
import type { RoiData, AnalyticsFilter } from '@/types/dashboard';

const { Text } = Typography;

const platformLabels: Record<string, string> = {
  douyin: '抖音',
  xiaohongshu: '小红书',
  wechat_channel: '视频号',
  bilibili: 'B站',
};

interface RoiPanelProps {
  refreshTick?: number;
  /** Task 17.2: 筛选条件（时间/平台/账号/内容维度） */
  filters?: AnalyticsFilter;
}

/**
 * Task 17.1: ROI 投入产出分析面板
 *
 * 设计意图：
 *   展示内容营销投入产出比，量化每一元投入带来的收益。
 *   - 顶部：3 个汇总指标卡片（总投入/总产出/ROI）
 *   - 中部：平台分组柱状图（投入 vs 产出）+ ROI 折线
 *   - 底部：成本来源说明（真实归因 vs 估算）
 *
 * 数据来源：
 *   优先使用 AttributionService 真实成本数据，无真实数据时降级为估算模型。
 *   通过 costSource 字段标识数据来源，让用户知晓数据可信度。
 */
const RoiPanel: React.FC<RoiPanelProps> = ({ refreshTick, filters }) => {
  const [data, setData] = useState<RoiData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      try {
        const result = await getRoi(filters);
        setData(result.data ?? null);
      } catch {
        setData(null);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, [refreshTick, filters]);

  /**
   * 顶部 3 个汇总指标卡片配置
   */
  const summaryCards = useMemo(() => {
    const ov = data ?? { totalCost: 0, totalRevenue: 0, roi: 0, costSource: 'estimated' as const };
    const isPositiveRoi = ov.roi >= 1;
    return [
      {
        title: '总投入',
        value: ov.totalCost,
        icon: <DollarOutlined />,
        color: 'var(--accent-amber, #8B6210)',
        prefix: '¥',
      },
      {
        title: '总产出',
        value: ov.totalRevenue,
        icon: <RiseOutlined />,
        color: 'var(--accent-green, #3D7A6E)',
        prefix: '¥',
      },
      {
        title: '投入产出比',
        value: ov.roi,
        icon: isPositiveRoi ? <RiseOutlined /> : <FallOutlined />,
        color: isPositiveRoi ? 'var(--accent-green, #3D7A6E)' : 'var(--accent-coral, #C73E3E)',
        prefix: '',
        suffix: ':1',
      },
    ];
  }, [data]);

  /**
   * 平台分组柱状图配置
   *
   * 展示各平台的投入与产出对比，使用双 Y 轴（金额 + ROI 倍数）
   */
  const platformChartOption = useMemo(() => {
    const byPlatform = data?.byPlatform ?? [];
    const platforms = byPlatform.map((p) => platformLabels[p.platform] || p.platform);

    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'cross' },
        formatter: (params: Array<{ axisValue: string; seriesName: string; value: number; dataIndex: number }>) => {
          const idx = params[0]?.dataIndex ?? 0;
          const item = byPlatform[idx];
          if (!item) return '';
          const lines = [params[0].axisValue];
          params.forEach((p) => {
            const isRoi = p.seriesName === 'ROI';
            const formatted = isRoi ? `${p.value.toFixed(2)}:1` : `¥${p.value.toLocaleString()}`;
            lines.push(`${p.seriesName}: ${formatted}`);
          });
          lines.push(`内容数: ${item.contentCount}`);
          return lines.join('<br/>');
        },
      },
      legend: { bottom: 0, data: ['投入', '产出', 'ROI'] },
      grid: { left: '3%', right: '4%', bottom: '15%', top: '15%', containLabel: true },
      xAxis: {
        type: 'category',
        data: platforms,
        axisLabel: { fontSize: 11 },
      },
      yAxis: [
        {
          type: 'value',
          name: '金额',
          axisLabel: {
            fontSize: 11,
            formatter: (val: number) => `¥${val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val}`,
          },
        },
        {
          type: 'value',
          name: 'ROI',
          axisLabel: { fontSize: 11, formatter: '{value}:1' },
        },
      ],
      series: [
        {
          name: '投入',
          type: 'bar',
          data: byPlatform.map((p) => p.cost),
          itemStyle: { color: '#8B6210', borderRadius: [4, 4, 0, 0] },
        },
        {
          name: '产出',
          type: 'bar',
          data: byPlatform.map((p) => p.revenue),
          itemStyle: { color: '#3D7A6E', borderRadius: [4, 4, 0, 0] },
        },
        {
          name: 'ROI',
          type: 'line',
          yAxisIndex: 1,
          data: byPlatform.map((p) => p.roi),
          itemStyle: { color: '#4a6fa5' },
          lineStyle: { width: 2 },
          symbol: 'circle',
          symbolSize: 6,
        },
      ],
    };
  }, [data]);

  return (
    <Card
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span>ROI 投入产出分析</span>
          {data && (
            <Tooltip title={data.costSource === 'attribution' ? '成本数据来自归因系统真实记录' : '成本数据为估算模型，可能存在偏差'}>
              <Tag color={data.costSource === 'attribution' ? 'green' : 'orange'} style={{ fontSize: 10 }}>
                {data.costSource === 'attribution' ? '真实归因' : '估算'}
              </Tag>
            </Tooltip>
          )}
        </div>
      }
    >
      <Spin spinning={loading}>
        {/* 顶部：3 个汇总指标卡片 */}
        <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
          {summaryCards.map((card) => (
            <Col xs={24} sm={8} key={card.title}>
              <div
                style={{
                  padding: 16,
                  borderRadius: 10,
                  background: 'var(--card-bg, #F5F3EF)',
                  border: '1px solid var(--divider-color, #E8E7E3)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                  <span style={{ color: card.color, fontSize: 18 }}>{card.icon}</span>
                  <Text type="secondary" style={{ fontSize: 12 }}>{card.title}</Text>
                </div>
                <div style={{ fontSize: 24, fontWeight: 600, color: card.color }}>
                  {card.prefix}
                  {card.value.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                  {card.suffix}
                </div>
              </div>
            </Col>
          ))}
        </Row>

        {/* 中部：平台分组柱状图 */}
        {data && data.byPlatform.length > 0 ? (
          <AutoChart
            echarts={echarts}
            option={platformChartOption}
            style={{ height: 'clamp(280px, 35vh, 380px)', width: '100%' }}
          />
        ) : (
          <Empty
            description={
              <span>
                暂无 ROI 数据
                <br />
                <Text type="secondary" style={{ fontSize: 11 }}>
                  <InfoCircleOutlined /> 需在归因模块配置成本数据
                </Text>
              </span>
            }
            style={{ padding: 40 }}
          />
        )}
      </Spin>
    </Card>
  );
};

export default RoiPanel;
