﻿﻿import React, { useMemo } from 'react';
import AutoChart from '@/components/charts/AutoChart';
import { echarts } from '@/lib/echartsSetup';
import { Empty } from 'antd';

interface TrendChartProps {
  data?: Array<{ date: string; count: number }>;
}

const TrendChart: React.FC<TrendChartProps> = ({ data }) => {
  // useMemo：仅在 data 变化时重建 option（含排序计算），避免无关重渲触发图表重绘
  // Hooks 必须在 early return 之前调用，否则违反 Rules of Hooks
  const option = useMemo(() => {
    if (!data || data.length === 0) return null;
    // 修复：先对整体数据按日期排序，再分别提取，避免 dates 排序后与 counts 错位
    const sorted = [...data].sort((a, b) => a.date.localeCompare(b.date));
    const dates = sorted.map((d) => d.date);
    const counts = sorted.map((d) => d.count);
    return {
      tooltip: { trigger: 'axis' },
      grid: { left: '3%', right: '4%', bottom: '3%', containLabel: true },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: dates,
      },
      yAxis: { type: 'value' },
      series: [
        {
          name: '采集量',
          type: 'line' as const,
          smooth: true,
          data: counts,
          itemStyle: { color: '#4A6FA5' },
          areaStyle: { color: 'rgba(74,111,165,0.08)' },
        },
      ],
    };
  }, [data]);

  if (!data || data.length === 0 || !option) {
    return <Empty description="暂无趋势数据" image={Empty.PRESENTED_IMAGE_SIMPLE} />;
  }

  return <AutoChart echarts={echarts} option={option} style={{ height: 350 }} />;
};

export default TrendChart;
