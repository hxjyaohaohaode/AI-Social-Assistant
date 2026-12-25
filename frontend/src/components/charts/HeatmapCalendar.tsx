/**
 * 热力日历图组件（Task 33 SubTask 33.3）
 *
 * 基于 echarts calendar + heatmap，展示按日期分布的活动强度。
 * 适用于发布频率、采集活跃度、互动量时间分布等场景。
 *
 * 数据来源：spec platform-comprehensive-upgrade-v2 Task 33.3
 * 截止时间：2026-07-16
 */
import React, { useMemo } from 'react';
import AutoChart from '@/components/charts/AutoChart';
import { echarts } from '@/lib/echartsSetup';
import EmptyState from '@/components/EmptyState';

export interface HeatmapCalendarProps {
  /** 数据项数组：[日期字符串 'YYYY-MM-DD', 数值] */
  data: Array<[string, number]>;
  /** 图表高度（px），默认 220 */
  height?: number;
  /** 年份（可选，默认从数据推断） */
  year?: number;
  /** 自定义类名 */
  className?: string;
}

const HeatmapCalendar: React.FC<HeatmapCalendarProps> = ({
  data,
  height = 220,
  year,
  className,
}) => {
  const option = useMemo(() => {
    const calYear = year || (data.length > 0 ? new Date(data[0][0]).getFullYear() : new Date().getFullYear());
    const maxVal = data.length > 0 ? Math.max(...data.map((d) => d[1])) : 100;

    return {
      tooltip: {
        trigger: 'item',
        backgroundColor: 'rgba(250, 249, 247, 0.95)',
        borderColor: '#E8E7E3',
        borderWidth: 1,
        textStyle: { color: '#1A1A1E', fontSize: 12 },
        formatter: (params: { value: [string, number] }) => {
          const [date, val] = params.value;
          return `${date}<br/>活跃度：${val}`;
        },
      },
      visualMap: {
        min: 0,
        max: maxVal,
        show: true,
        orient: 'horizontal',
        left: 'center',
        bottom: 8,
        itemWidth: 14,
        itemHeight: 120,
        inRange: {
          color: ['#F2F1ED', '#B5C9E0', '#4A6FA5', '#3F5F8F'],
        },
        textStyle: { color: '#8E8D89', fontSize: 11 },
      },
      calendar: {
        top: 32,
        left: 48,
        right: 24,
        cellSize: ['auto', 16],
        range: String(calYear),
        itemStyle: {
          borderWidth: 1.5,
          borderColor: '#FAF9F7',
          color: '#F2F1ED',
        },
        yearLabel: { show: false },
        monthLabel: {
          nameMap: 'cn',
          color: '#6B6A66',
          fontSize: 11,
        },
        dayLabel: {
          firstDay: 1,
          nameMap: 'cn',
          color: '#8E8D89',
          fontSize: 10,
        },
        splitLine: { show: false },
      },
      series: [
        {
          type: 'heatmap' as const,
          coordinateSystem: 'calendar',
          data,
          itemStyle: {
            borderRadius: 2,
          },
        },
      ],
    };
  }, [data, year]);

  if (!data || data.length === 0) {
    return <EmptyState type="data" description="暂无日历数据" imageSize={120} />;
  }

  return (
    <div className={className} style={{ width: '100%' }}>
      <AutoChart echarts={echarts} option={option} style={{ height, width: '100%' }} />
    </div>
  );
};

export default HeatmapCalendar;
