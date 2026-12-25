﻿﻿﻿import React, { useEffect, useMemo, useState } from 'react';
import { Card, Segmented } from 'antd';
import AutoChart from '@/components/charts/AutoChart';
import { echarts } from '@/lib/echartsSetup';
import { getTrends } from '@/services/analytics';
import { parseOr, trendDataSchema } from '@/utils/schema-guard';
import type { TrendData, TrendPeriod } from '@/types/dashboard';

const defaultTrendData: TrendData = { dates: [], publishCounts: [], engagementRates: [] };

interface FollowersTrendProps {
  /** 父组件 focus 刷新信号，变化时触发重新拉取 */
  refreshTick?: number;
}

const FollowersTrend: React.FC<FollowersTrendProps> = ({ refreshTick }) => {
  const [period, setPeriod] = useState<TrendPeriod>('7d');
  const [trendData, setTrendData] = useState<TrendData>(defaultTrendData);

  const fetchData = async () => {
    try {
      const result = await getTrends(period);
      setTrendData(parseOr(trendDataSchema, result.data, defaultTrendData, 'dashboard/trends'));
    } catch {
      setTrendData(defaultTrendData);
    }
  };

  useEffect(() => {
    fetchData();
    // focus 刷新由父组件通过 refreshTick 驱动，避免多个子组件各自监听 focus 造成事件风暴
  }, [period, refreshTick]);

  // useMemo：仅在 trendData 变化时重建 option，避免父组件无关重渲触发图表重绘
  const option = useMemo(() => ({
    tooltip: { trigger: 'axis' },
    legend: { data: ['发布数', '互动率'] },
    grid: { left: '3%', right: '4%', bottom: '3%', containLabel: true },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: trendData.dates,
    },
    yAxis: [
      { type: 'value', name: '发布数' },
      { type: 'value', name: '互动率', axisLabel: { formatter: '{value}%' } },
    ],
    series: [
      {
        name: '发布数',
        type: 'line',
        smooth: true,
        data: trendData.publishCounts,
        itemStyle: { color: '#4A6FA5' },
      },
      {
        name: '互动率',
        type: 'line',
        smooth: true,
        yAxisIndex: 1,
        data: trendData.engagementRates.map((r: number) => +(r * 100).toFixed(2)),
        itemStyle: { color: '#3D7A6E' },
      },
    ],
  }), [trendData]);

  return (
    <Card
      title="趋势分析"
      extra={
        <Segmented
          options={[
            { label: '7天', value: '7d' },
            { label: '30天', value: '30d' },
            { label: '90天', value: '90d' },
          ]}
          value={period}
          onChange={(val) => setPeriod(val as TrendPeriod)}
        />
      }
    >
      <AutoChart
        echarts={echarts}
        option={option}
        style={{ height: 'clamp(280px, 35vh, 400px)', width: '100%' }}
      />
    </Card>
  );
};

export default FollowersTrend;
