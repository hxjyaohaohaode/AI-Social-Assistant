/**
 * 对比柱状图组件（Task 33 SubTask 33.3）
 *
 * 支持横向/纵向柱状对比、多系列分组、圆角柱体、渐变填充。
 * 适用于"平台对比"、"账号对比"、"本期 vs 上期"等场景。
 *
 * 数据来源：spec platform-comprehensive-upgrade-v2 Task 33.3
 * 截止时间：2026-07-16
 */
import React, { useMemo } from 'react';
import AutoChart from '@/components/charts/AutoChart';
import { echarts } from '@/lib/echartsSetup';
import EmptyState from '@/components/EmptyState';

export interface ComparisonBarSeries {
  /** 系列名称 */
  name: string;
  /** 数值数组 */
  data: number[];
  /** 柱体颜色（可选） */
  color?: string;
}

export interface ComparisonBarProps {
  /** 类目标签数组 */
  categories: string[];
  /** 数据系列 */
  series: ComparisonBarSeries[];
  /** 图表高度（px），默认 320 */
  height?: number;
  /** 方向：vertical 纵向（默认） / horizontal 横向 */
  direction?: 'vertical' | 'horizontal';
  /** 是否堆叠，默认 false */
  stack?: boolean;
  /** 自定义类名 */
  className?: string;
}

const DEFAULT_COLORS = ['#4A6FA5', '#3D7A6E', '#E8A838', '#5B7DB1'];

const ComparisonBar: React.FC<ComparisonBarProps> = ({
  categories,
  series,
  height = 320,
  direction = 'vertical',
  stack = false,
  className,
}) => {
  const option = useMemo(() => {
    const isHorizontal = direction === 'horizontal';
    const seriesList = series.map((s, idx) => {
      const color = s.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length];
      return {
        name: s.name,
        type: 'bar' as const,
        data: s.data,
        stack: stack ? 'total' : undefined,
        barMaxWidth: 32,
        barCategoryGap: '30%',
        itemStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color },
            { offset: 1, color: `${color}99` },
          ]),
          borderRadius: isHorizontal ? [0, 4, 4, 0] : [4, 4, 0, 0],
        },
        emphasis: {
          itemStyle: { color: `${color}CC` },
        },
      };
    });

    const categoryAxis = {
      type: 'category' as const,
      data: categories,
      axisLine: { lineStyle: { color: '#E8E7E3' } },
      axisLabel: { color: '#8E8D89', fontSize: 11 },
      axisTick: { show: false },
    };

    const valueAxis = {
      type: 'value' as const,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: '#8E8D89', fontSize: 11 },
      splitLine: { lineStyle: { color: '#F2F1ED', type: 'dashed' as const } },
    };

    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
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
      xAxis: isHorizontal ? valueAxis : categoryAxis,
      yAxis: isHorizontal ? categoryAxis : valueAxis,
      series: seriesList,
    };
  }, [categories, series, direction, stack]);

  if (!series || series.length === 0 || categories.length === 0) {
    return <EmptyState type="data" description="暂无对比数据" imageSize={120} />;
  }

  return (
    <div className={className} style={{ width: '100%' }}>
      <AutoChart echarts={echarts} option={option} style={{ height, width: '100%' }} />
    </div>
  );
};

export default ComparisonBar;
