import React, { useEffect, useMemo, useState } from 'react';
import { Card, Row, Col, Empty, Spin, Typography, Tag, Tooltip } from 'antd';
import {
  ArrowUpOutlined,
  ArrowDownOutlined,
  MinusOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import AutoChart from '@/components/charts/AutoChart';
import { echarts } from '@/lib/echartsSetup';
import { getTrendPrediction } from '@/services/analytics';
import type { TrendPredictionData } from '@/types/dashboard';

const { Text } = Typography;

interface TrendPredictionPanelProps {
  refreshTick?: number;
}

/**
 * Task 17.1: 趋势预测分析面板
 *
 * 设计意图：
 *   基于历史数据使用线性回归预测未来 7 天的播放量与互动量趋势。
 *   - 顶部：趋势方向指示 + 置信度
 *   - 中部：折线图展示历史数据 + 预测数据（不同色阶区分）
 *
 * 算法说明：
 *   后端使用简单线性回归（y = a + b*x），基于历史 N 天数据计算斜率 b，
 *   外推得到未来 7 天预测值。置信度基于历史数据变异系数（CV）计算：
 *   CV 越小，预测越可靠。
 */
const TrendPredictionPanel: React.FC<TrendPredictionPanelProps> = ({ refreshTick }) => {
  const [data, setData] = useState<TrendPredictionData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      try {
        const result = await getTrendPrediction({ historicalDays: 30, predictDays: 7 });
        setData(result.data ?? null);
      } catch {
        setData(null);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, [refreshTick]);

  /**
   * 趋势方向图标映射
   */
  const trendIcon = useMemo(() => {
    if (!data) return null;
    const { playTrend, engagementTrend } = data.metadata;
    const iconMap = {
      up: { icon: <ArrowUpOutlined />, color: 'var(--accent-green, #3D7A6E)' },
      down: { icon: <ArrowDownOutlined />, color: 'var(--accent-coral, #C73E3E)' },
      stable: { icon: <MinusOutlined />, color: 'var(--text-secondary, #6B6A66)' },
    };
    return {
      play: iconMap[playTrend],
      engagement: iconMap[engagementTrend],
    };
  }, [data]);

  /**
   * 折线图配置
   *
   * 历史数据使用实线 + 圆点标记，预测数据使用虚线 + 阴影区域
   */
  const chartOption = useMemo(() => {
    if (!data) return {};
    const historicalDates = data.historical.map((d) => d.date);
    const predictedDates = data.predicted.map((d) => d.date);
    // 历史与预测之间需要连接，预测的首个数据点应继承历史末尾值
    const allDates = [...historicalDates, ...predictedDates];

    // 历史播放数据 + 预测播放数据（前 N 个为 null）
    const playsSeries = [
      ...data.historical.map((d) => d.plays),
      ...data.predicted.map((d) => d.plays),
    ];

    // 历史互动数据 + 预测互动数据
    const engagementSeries = [
      ...data.historical.map((d) => d.engagement),
      ...data.predicted.map((d) => d.engagement),
    ];

    // 标记预测起始位置（用于分割线）
    const markLine = historicalDates.length > 0
      ? {
        symbol: 'none' as const,
        lineStyle: { type: 'dashed' as const, color: '#B5B4B0' },
        data: [{ xAxis: historicalDates.length - 1 }],
        label: { formatter: '预测起点', position: 'start' as const, fontSize: 10 },
      }
      : undefined;

    return {
      tooltip: {
        trigger: 'axis',
        formatter: (params: { axisValue: string; seriesName: string; value: number; dataIndex: number }[]) => {
          const lines = [params[0].axisValue];
          params.forEach((p) => {
            const isPredicted = p.dataIndex >= historicalDates.length;
            const tag = isPredicted ? ' (预测)' : '';
            lines.push(`${p.seriesName}${tag}: ${Number(p.value).toLocaleString()}`);
          });
          return lines.join('<br/>');
        },
      },
      legend: { bottom: 0, data: ['播放量', '互动量'] },
      grid: { left: '3%', right: '4%', bottom: '15%', top: '10%', containLabel: true },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: allDates,
        axisLabel: { fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        axisLabel: { fontSize: 11 },
      },
      series: [
        {
          name: '播放量',
          type: 'line',
          smooth: true,
          data: playsSeries,
          symbol: 'circle',
          symbolSize: 5,
          itemStyle: { color: '#4a6fa5' },
          lineStyle: { width: 2 },
          markLine,
        },
        {
          name: '互动量',
          type: 'line',
          smooth: true,
          data: engagementSeries,
          symbol: 'circle',
          symbolSize: 5,
          itemStyle: { color: '#e8a838' },
          lineStyle: { width: 2 },
        },
      ],
    };
  }, [data]);

  return (
    <Card
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <ThunderboltOutlined style={{ color: 'var(--accent-purple, #8b5cf6)' }} />
          <span>趋势预测（未来 7 天）</span>
          {data && (
            <Tooltip title={`基于过去 ${data.metadata.historicalDays} 天数据，使用线性回归预测`}>
              <Tag color="purple" style={{ fontSize: 10 }}>AI 预测</Tag>
            </Tooltip>
          )}
        </div>
      }
    >
      <Spin spinning={loading}>
        {data ? (
          <>
            {/* 顶部：趋势方向 + 置信度 */}
            <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
              <Col xs={24} sm={8}>
                <div
                  style={{
                    padding: 14,
                    borderRadius: 10,
                    background: 'var(--card-bg, #F5F3EF)',
                    border: '1px solid var(--divider-color, #E8E7E3)',
                  }}
                >
                  <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
                    播放量趋势
                  </Text>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {trendIcon?.play.icon}
                    <span style={{ fontSize: 18, fontWeight: 600, color: trendIcon?.play.color }}>
                      {data.metadata.playTrend === 'up' ? '上升' : data.metadata.playTrend === 'down' ? '下降' : '平稳'}
                    </span>
                  </div>
                </div>
              </Col>
              <Col xs={24} sm={8}>
                <div
                  style={{
                    padding: 14,
                    borderRadius: 10,
                    background: 'var(--card-bg, #F5F3EF)',
                    border: '1px solid var(--divider-color, #E8E7E3)',
                  }}
                >
                  <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
                    互动量趋势
                  </Text>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {trendIcon?.engagement.icon}
                    <span style={{ fontSize: 18, fontWeight: 600, color: trendIcon?.engagement.color }}>
                      {data.metadata.engagementTrend === 'up' ? '上升' : data.metadata.engagementTrend === 'down' ? '下降' : '平稳'}
                    </span>
                  </div>
                </div>
              </Col>
              <Col xs={24} sm={8}>
                <div
                  style={{
                    padding: 14,
                    borderRadius: 10,
                    background: 'var(--card-bg, #F5F3EF)',
                    border: '1px solid var(--divider-color, #E8E7E3)',
                  }}
                >
                  <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
                    预测置信度
                  </Text>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span
                      style={{
                        fontSize: 18,
                        fontWeight: 600,
                        color:
                          data.metadata.confidence >= 0.7
                            ? 'var(--accent-green, #3D7A6E)'
                            : data.metadata.confidence >= 0.4
                              ? 'var(--accent-amber, #8B6210)'
                              : 'var(--accent-coral, #C73E3E)',
                      }}
                    >
                      {(data.metadata.confidence * 100).toFixed(0)}%
                    </span>
                    <Tooltip title="置信度基于历史数据稳定性计算，越高代表预测越可靠">
                      <Text type="secondary" style={{ fontSize: 10 }}>
                        (基于变异系数)
                      </Text>
                    </Tooltip>
                  </div>
                </div>
              </Col>
            </Row>

            {/* 中部：折线图 */}
            <AutoChart
              echarts={echarts}
              option={chartOption}
              style={{ height: 'clamp(280px, 35vh, 380px)', width: '100%' }}
            />
          </>
        ) : (
          <Empty description="暂无足够历史数据进行预测" style={{ padding: 40 }} />
        )}
      </Spin>
    </Card>
  );
};

export default TrendPredictionPanel;
