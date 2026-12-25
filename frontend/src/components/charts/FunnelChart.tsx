/**
 * 漏斗图组件（Task 33 SubTask 33.3）
 *
 * 展示转化漏斗各阶段数据，支持自定义颜色、占比标签、平滑过渡。
 * 适用于获客转化、发布流程、审核流程等场景。
 *
 * 数据来源：spec platform-comprehensive-upgrade-v2 Task 33.3
 * 截止时间：2026-07-16
 */
import React, { useMemo } from 'react';
import AutoChart from '@/components/charts/AutoChart';
import { echarts } from '@/lib/echartsSetup';
import EmptyState from '@/components/EmptyState';

export interface FunnelStage {
  /** 阶段名称 */
  name: string;
  /** 数值 */
  value: number;
}

export interface FunnelChartProps {
  /** 漏斗各阶段数据 */
  data: FunnelStage[];
  /** 图表高度（px），默认 320 */
  height?: number;
  /** 排序方向：descending 降序（默认，上宽下窄）/ ascending 升序 */
  sort?: 'descending' | 'ascending';
  /** 自定义类名 */
  className?: string;
}

const FUNNEL_COLORS = ['#4A6FA5', '#5B7FB5', '#3D7A6E', '#4A8C7E', '#E8A838', '#F0B850'];

const FunnelChart: React.FC<FunnelChartProps> = ({
  data,
  height = 320,
  sort = 'descending',
  className,
}) => {
  const option = useMemo(() => {
    const chartData = data.map((d, idx) => ({
      name: d.name,
      value: d.value,
      itemStyle: {
        color: new echarts.graphic.LinearGradient(0, 0, 1, 0, [
          { offset: 0, color: FUNNEL_COLORS[idx % FUNNEL_COLORS.length] },
          { offset: 1, color: `${FUNNEL_COLORS[idx % FUNNEL_COLORS.length]}CC` },
        ]),
        borderColor: '#FAF9F7',
        borderWidth: 2,
      },
    }));

    return {
      tooltip: {
        trigger: 'item',
        backgroundColor: 'rgba(250, 249, 247, 0.95)',
        borderColor: '#E8E7E3',
        borderWidth: 1,
        textStyle: { color: '#1A1A1E', fontSize: 12 },
        formatter: (params: { name: string; value: number; percent: number }) => {
          return `${params.name}<br/>数值：${params.value}<br/>占比：${params.percent}%`;
        },
      },
      legend: {
        top: 8,
        right: 16,
        textStyle: { color: '#6B6A66', fontSize: 12 },
        itemWidth: 12,
        itemHeight: 8,
        icon: 'roundRect',
      },
      grid: { left: 16, right: 24, bottom: 16, top: 48, containLabel: true },
      series: [
        {
          type: 'funnel' as const,
          left: '10%',
          right: '10%',
          top: 56,
          bottom: 32,
          width: '80%',
          min: 0,
          max: data.length > 0 ? Math.max(...data.map((d) => d.value)) : 100,
          minSize: '20%',
          maxSize: '100%',
          sort,
          gap: 2,
          label: {
            show: true,
            position: 'inside' as const,
            color: '#FAF9F7',
            fontSize: 12,
            fontWeight: 500,
          },
          labelLine: {
            length: 10,
            lineStyle: { width: 1, type: 'solid' as const, color: '#B5B4B0' },
          },
          itemStyle: {
            borderColor: '#FAF9F7',
            borderWidth: 2,
          },
          emphasis: {
            label: { fontSize: 13, fontWeight: 600 },
          },
          data: chartData,
        },
      ],
    };
  }, [data, sort]);

  if (!data || data.length === 0) {
    return <EmptyState type="data" description="暂无漏斗数据" imageSize={120} />;
  }

  return (
    <div className={className} style={{ width: '100%' }}>
      <AutoChart echarts={echarts} option={option} style={{ height, width: '100%' }} />
    </div>
  );
};

export default FunnelChart;
