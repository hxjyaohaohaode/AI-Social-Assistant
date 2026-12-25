import React, { useEffect, useMemo, useState } from 'react';
import { Card, Empty, Spin } from 'antd';
import AutoChart from '@/components/charts/AutoChart';
import { echarts } from '@/lib/echartsSetup';
import { getPlatformDistribution } from '@/services/analytics';
import { parseOr, platformDistributionSchema } from '@/utils/schema-guard';
import type { PlatformDistributionItem } from '@/types/dashboard';

const platformNames: Record<string, string> = {
  douyin: '抖音',
  xiaohongshu: '小红书',
  wechat_channel: '视频号',
};

/**
 * 平台分布饼图
 * 字段对齐：后端返回 { platform: string; count: number }[]，前端 PlatformDistributionItem 同构。
 * 数学计算：饼图百分比由 ECharts 自动按 value 比例计算，无需前端预算。
 */
interface PlatformDistributionProps {
  /** 父组件 focus 刷新信号，变化时触发重新拉取 */
  refreshTick?: number;
}

const PlatformDistribution: React.FC<PlatformDistributionProps> = ({ refreshTick }) => {
  const [data, setData] = useState<PlatformDistributionItem[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchData = async () => {
    setLoading(true);
    try {
      const result = await getPlatformDistribution();
      setData(parseOr(platformDistributionSchema, result.data, [], 'dashboard/platform-distribution'));
    } catch {
      setData([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    // focus 刷新由父组件通过 refreshTick 驱动，避免多个子组件各自监听 focus 造成事件风暴
  }, [refreshTick]);

  // useMemo：仅在 data 变化时重建 option，避免父组件无关重渲触发图表重绘
  const option = useMemo(() => ({
    tooltip: {
      trigger: 'item',
      formatter: '{b}: {c} ({d}%)',
    },
    legend: { bottom: 0 },
    series: [
      {
        type: 'pie',
        radius: ['40%', '70%'],
        avoidLabelOverlap: false,
        itemStyle: { borderRadius: 6, borderColor: '#FAF9F7', borderWidth: 2 },
        label: { show: false },
        emphasis: { label: { show: true, fontSize: 14, fontWeight: 'bold' } },
        data: data.map((d) => ({
          name: platformNames[d.platform] || d.platform,
          value: d.count,
        })),
      },
    ],
  }), [data]);

  return (
    <Card title="平台分布">
      {loading ? (
        <div style={{ textAlign: 'center', padding: 40 }}><Spin /></div>
      ) : data.length === 0 ? (
        <Empty description="暂无数据" />
      ) : (
        <AutoChart
          echarts={echarts}
          option={option}
          style={{ height: 'clamp(260px, 32vh, 380px)', width: '100%' }}
        />
      )}
    </Card>
  );
};

export default PlatformDistribution;
