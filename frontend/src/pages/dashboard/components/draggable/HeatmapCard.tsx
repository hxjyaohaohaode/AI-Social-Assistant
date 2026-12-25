/**
 * 热力图卡片（任务2.3 - 热力图卡片）
 *
 * 7 天 × 24 小时活跃度热力图，使用 ECharts heatmap
 * 柔和靛青色系（任务2.5：柔和色，不纯硬色）
 */
import React, { useMemo } from 'react';
import { Typography } from 'antd';
import AutoChart from '@/components/charts/AutoChart';
import Icon from '@/components/Icon';
import type { DashboardCardProps, HeatmapCell } from './types';

/** 星期标签 */
const WEEK_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

/** 小时标签（每 3 小时显示一次，避免拥挤） */
const HOUR_LABELS = Array.from({ length: 24 }, (_, h) => `${h}`);

/** 空数据态占位 — 轻量自定义实现（规范9.2情感化：温和引导，不使用 antd Empty） */
const EmptyState: React.FC<{ message: string }> = ({ message }) => (
  <div
    style={{
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      flex: '1 1 auto',
      padding: '24px',
      gap: '8px',
      minHeight: 200,
    }}
  >
    <Icon name="Inbox" size={32} color="#B5B4B0" />
    <Typography.Text type="secondary" style={{ fontSize: 13 }}>
      {message}
    </Typography.Text>
  </div>
);

const HeatmapCard: React.FC<DashboardCardProps> = ({ config, data, loading }) => {
  const cells = data && data.cardType === 'heatmap' ? data.cells : [];
  const title = data && data.cardType === 'heatmap' ? data.title : config.title;

  const option = useMemo(() => {
    // 转换为 ECharts 数据格式 [hour, dayOfWeek, value]
    const seriesData: [number, number, number][] = cells.map((c: HeatmapCell) => [
      c.hour,
      c.dayOfWeek,
      c.value,
    ]);
    return {
      tooltip: {
        position: 'top',
        backgroundColor: 'rgba(250, 249, 247, 0.95)',
        borderColor: 'rgba(255, 255, 255, 0.5)',
        borderWidth: 1,
        textStyle: { color: '#1A1A1E', fontSize: 12 },
        formatter: (params: { value: [number, number, number] }) => {
          const [h, d, v] = params.value;
          return `${WEEK_LABELS[d]} ${h}:00<br/>活跃度：<b>${(v * 100).toFixed(1)}%</b>`;
        },
      },
      grid: { top: 16, right: 8, bottom: 32, left: 44, height: '70%' },
      xAxis: {
        type: 'category',
        data: HOUR_LABELS,
        splitArea: { show: false },
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: '#8E8D89', fontSize: 10, interval: 2 },
      },
      yAxis: {
        type: 'category',
        data: WEEK_LABELS,
        splitArea: { show: false },
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: '#8E8D89', fontSize: 10 },
      },
      visualMap: {
        min: 0,
        max: 1,
        show: false,
        inRange: {
          // 柔和靛青色系渐变（任务2.5：不纯硬色）
          color: ['#FAF9F7', '#B8C8DE', '#6B8FC5', '#4A6FA5'],
        },
      },
      series: [
        {
          type: 'heatmap',
          data: seriesData,
          itemStyle: { borderRadius: 3, borderColor: '#FAF9F7', borderWidth: 1 },
          emphasis: { itemStyle: { shadowBlur: 6, shadowColor: 'rgba(74, 111, 165, 0.3)' } },
        },
      ],
    };
  }, [cells]);

  return (
    <div className="heatmap-card">
      <div className="heatmap-card__header">
        <span className="heatmap-card__title">{title}</span>
      </div>
      {loading ? (
        <div className="heatmap-card__skeleton" />
      ) : cells.length === 0 ? (
        <EmptyState message="暂无活跃时段数据" />
      ) : (
        <AutoChart
          option={option}
          style={{ height: 'calc(100% - 36px)', minHeight: 200 }}
          opts={{ renderer: 'svg' }}
          notMerge
          lazyUpdate
        />
      )}
    </div>
  );
};

export default HeatmapCard;
