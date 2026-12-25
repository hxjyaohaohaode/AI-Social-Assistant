/**
 * 多维雷达图组件（Task 33 SubTask 33.3）
 *
 * 支持多系列对比的多维度雷达图，适用于内容质量评估、账号画像、
 * 多维指标对比等场景。
 *
 * 数据来源：spec platform-comprehensive-upgrade-v2 Task 33.3
 * 截止时间：2026-07-16
 */
import React, { useMemo } from 'react';
import AutoChart from '@/components/charts/AutoChart';
import { echarts } from '@/lib/echartsSetup';
import EmptyState from '@/components/EmptyState';

export interface RadarDimension {
  /** 维度名称 */
  name: string;
  /** 维度最大值（可选，默认 100） */
  max?: number;
}

export interface RadarMultiDimSeries {
  /** 系列名称 */
  name: string;
  /** 各维度数值数组（顺序与 dimensions 一致） */
  data: number[];
  /** 线条颜色（可选） */
  color?: string;
}

export interface RadarMultiDimProps {
  /** 维度定义 */
  dimensions: RadarDimension[];
  /** 数据系列 */
  series: RadarMultiDimSeries[];
  /** 图表高度（px），默认 320 */
  height?: number;
  /** 自定义类名 */
  className?: string;
}

const DEFAULT_COLORS = ['#4A6FA5', '#3D7A6E', '#E8A838'];

const RadarMultiDim: React.FC<RadarMultiDimProps> = ({
  dimensions,
  series,
  height = 320,
  className,
}) => {
  const option = useMemo(() => {
    const indicator = dimensions.map((d) => ({ name: d.name, max: d.max ?? 100 }));
    const seriesList = series.map((s, idx) => {
      const color = s.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length];
      return {
        name: s.name,
        type: 'radar' as const,
        data: [
          {
            value: s.data,
            name: s.name,
            lineStyle: { color, width: 2 },
            itemStyle: { color },
            areaStyle: { color: `${color}22` },
          },
        ],
        symbol: 'circle',
        symbolSize: 5,
      };
    });

    return {
      tooltip: {
        trigger: 'item',
        backgroundColor: 'rgba(250, 249, 247, 0.95)',
        borderColor: '#E8E7E3',
        borderWidth: 1,
        textStyle: { color: '#1A1A1E', fontSize: 12 },
      },
      legend: {
        top: 8,
        right: 16,
        textStyle: { color: '#6B6A66', fontSize: 12 },
        itemWidth: 12,
        itemHeight: 8,
        icon: 'roundRect',
      },
      radar: {
        indicator,
        center: ['50%', '55%'],
        radius: '65%',
        splitNumber: 4,
        axisName: {
          color: '#525150',
          fontSize: 12,
        },
        splitLine: {
          lineStyle: { color: '#E8E7E3' },
        },
        splitArea: {
          areaStyle: {
            color: ['rgba(250,249,247,0.3)', 'rgba(242,241,237,0.3)'],
          },
        },
        axisLine: {
          lineStyle: { color: '#E8E7E3' },
        },
      },
      series: seriesList,
    };
  }, [dimensions, series]);

  if (!series || series.length === 0 || dimensions.length < 3) {
    return <EmptyState type="data" description="暂无多维数据" imageSize={120} />;
  }

  return (
    <div className={className} style={{ width: '100%' }}>
      <AutoChart echarts={echarts} option={option} style={{ height, width: '100%' }} />
    </div>
  );
};

export default RadarMultiDim;
