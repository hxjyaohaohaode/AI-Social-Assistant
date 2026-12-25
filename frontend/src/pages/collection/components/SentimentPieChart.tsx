﻿﻿import React, { useMemo } from 'react';
import AutoChart from '@/components/charts/AutoChart';
import { echarts } from '@/lib/echartsSetup';
import { Empty } from 'antd';

interface SentimentPieChartProps {
  data?: {
    total: number;
    platformBreakdown: Array<{ platform: string; count: number }>;
  };
}

const PLATFORM_LABELS: Record<string, string> = {
  douyin: '抖音',
  xiaohongshu: '小红书',
  wechat_channel: '视频号',
};

const PLATFORM_COLORS: Record<string, string> = {
  douyin: '#4A6FA5',
  xiaohongshu: '#C73E3E',
  wechat_channel: '#3D7A6E',
};

const SentimentPieChart: React.FC<SentimentPieChartProps> = ({ data }) => {
  // useMemo：仅在 data 变化时重建 option，避免无关重渲触发图表重绘
  // Hooks 必须在 early return 之前调用，否则违反 Rules of Hooks
  const option = useMemo(() => {
    if (!data || !data.platformBreakdown || data.platformBreakdown.length === 0) return null;
    return {
      tooltip: {
        trigger: 'item' as const,
        formatter: '{b}: {c} ({d}%)',
      },
      legend: { bottom: 0 },
      series: [
        {
          type: 'pie' as const,
          radius: ['35%', '65%'],
          center: ['50%', '45%'],
          data: data.platformBreakdown.map((item) => ({
            value: item.count,
            name: PLATFORM_LABELS[item.platform] || item.platform,
            itemStyle: { color: PLATFORM_COLORS[item.platform] || '#8B6210' },
          })),
          label: { formatter: '{b}\n{d}%' },
          itemStyle: { borderRadius: 4, borderColor: '#FAF9F7', borderWidth: 2 },
        },
      ],
    };
  }, [data]);

  if (!data || !data.platformBreakdown || data.platformBreakdown.length === 0 || !option) {
    return <Empty description="暂无平台分布数据" image={Empty.PRESENTED_IMAGE_SIMPLE} />;
  }

  return <AutoChart echarts={echarts} option={option} style={{ height: 300 }} />;
};

export default SentimentPieChart;
