/**
 * 趋势图组件（Task 33 SubTask 33.3）
 *
 * 基于 echarts-for-react 的折线/面积趋势图，支持多系列、平滑曲线、
 * 渐变填充。色彩使用品牌色系，遵循浅色配色规范。
 *
 * 数据来源：spec platform-comprehensive-upgrade-v2 Task 33.3
 * 截止时间：2026-07-16
 */
import React, { useMemo } from 'react';
import AutoChart from '@/components/charts/AutoChart';
import { echarts } from '@/lib/echartsSetup';
import EmptyState from '@/components/EmptyState';

export interface TrendChartSeries {
  /** 系列名称 */
  name: string;
  /** 数值数组 */
  data: number[];
  /** 线条颜色（可选，默认使用品牌色循环） */
  color?: string;
}

export interface TrendChartProps {
  /** X 轴标签数组 */
  categories: string[];
  /** 数据系列数组 */
  series: TrendChartSeries[];
  /** 图表高度（px），默认 320 */
  height?: number;
  /** 是否显示面积填充，默认 true */
  area?: boolean;
  /** 是否平滑曲线，默认 true */
  smooth?: boolean;
  /** 自定义类名 */
  className?: string;
}

const DEFAULT_COLORS = ['#4A6FA5', '#3D7A6E', '#E8A838', '#5B7DB1'];

const TrendChart: React.FC<TrendChartProps> = ({
  categories,
  series,
  height = 320,
  area = true,
  smooth = true,
  className,
}) => {
  const option = useMemo(() => {
    const seriesList = series.map((s, idx) => {
      const color = s.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length];
      return {
        name: s.name,
        type: 'line' as const,
        smooth,
        data: s.data,
        symbol: 'circle',
        symbolSize: 6,
        lineStyle: { color, width: 2 },
        itemStyle: { color },
        areaStyle: area
          ? {
              color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: `${color}33` },
                { offset: 1, color: `${color}05` },
              ]),
            }
          : undefined,
      };
    });

    return {
      tooltip: {
        trigger: 'axis',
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
      grid: { left: 16, right: 24, bottom: 16, top: 48, containLabel: true },
      xAxis: {
        type: 'category' as const,
        boundaryGap: false,
        data: categories,
        axisLine: { lineStyle: { color: '#E8E7E3' } },
        axisLabel: { color: '#8E8D89', fontSize: 11 },
        axisTick: { show: false },
      },
      yAxis: {
        type: 'value' as const,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: '#8E8D89', fontSize: 11 },
        splitLine: { lineStyle: { color: '#F2F1ED', type: 'dashed' as const } },
      },
      series: seriesList,
    };
  }, [categories, series, area, smooth]);

  if (!series || series.length === 0 || categories.length === 0) {
    return <EmptyState type="data" description="暂无趋势数据" imageSize={120} />;
  }

  return (
    <div className={className} style={{ width: '100%' }}>
      <AutoChart echarts={echarts} option={option} style={{ height, width: '100%' }} />
    </div>
  );
};

export default TrendChart;
