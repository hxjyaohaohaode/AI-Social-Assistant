/**
 * 趋势图卡片（任务2.3 - 趋势图卡片）
 *
 * 使用 ECharts 渲染折线图，柔和色不纯硬色（任务2.5 spec）
 * 支持 7/30 天数据展示
 */
import React, { useMemo } from 'react';
import { Typography } from 'antd';
import AutoChart from '@/components/charts/AutoChart';
import Icon from '@/components/Icon';
import type { DashboardCardProps } from './types';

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
      minHeight: 140,
    }}
  >
    <Icon name="Inbox" size={32} color="#B5B4B0" />
    <Typography.Text type="secondary" style={{ fontSize: 13 }}>
      {message}
    </Typography.Text>
  </div>
);

const TrendChartCard: React.FC<DashboardCardProps> = ({ config, data, loading }) => {
  const points = data && data.cardType === 'trend' ? data.points : [];
  const color = data && data.cardType === 'trend' ? data.color : '#4A6FA5';

  const option = useMemo(() => {
    const xAxisData = points.map((p) => p.date);
    const seriesData = points.map((p) => p.value);
    return {
      grid: { top: 16, right: 16, bottom: 28, left: 40 },
      tooltip: {
        trigger: 'axis',
        backgroundColor: 'rgba(250, 249, 247, 0.95)',
        borderColor: 'rgba(255, 255, 255, 0.5)',
        borderWidth: 1,
        textStyle: { color: '#1A1A1E', fontSize: 12 },
        formatter: (params: { axisValue: string; data: number }[]) => {
          const p = params[0];
          return `${p.axisValue}<br/>值：<b>${p.data.toLocaleString('zh-CN')}</b>`;
        },
      },
      xAxis: {
        type: 'category',
        data: xAxisData,
        axisLine: { lineStyle: { color: '#D1D0CC' } },
        axisLabel: { color: '#8E8D89', fontSize: 11 },
        axisTick: { show: false },
      },
      yAxis: {
        type: 'value',
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: '#8E8D89', fontSize: 11 },
        splitLine: { lineStyle: { color: 'rgba(209, 208, 204, 0.4)' } },
      },
      series: [
        {
          type: 'line',
          data: seriesData,
          smooth: true,
          symbol: 'circle',
          symbolSize: 6,
          lineStyle: { color, width: 2.5 },
          itemStyle: { color, borderColor: '#FAF9F7', borderWidth: 2 },
          // 渐变填充（柔和，不纯硬色）
          areaStyle: {
            color: {
              type: 'linear',
              x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [
                { offset: 0, color: `${color}33` },
                { offset: 1, color: `${color}05` },
              ],
            },
          },
        },
      ],
    };
  }, [points, color]);

  return (
    <div className="trend-card">
      <div className="trend-card__header">
        <span className="trend-card__title">
          {data && data.cardType === 'trend' ? data.title : config.title}
        </span>
      </div>
      {loading ? (
        <div className="trend-card__skeleton" />
      ) : points.length === 0 ? (
        <EmptyState message="暂无趋势数据" />
      ) : (
        <AutoChart
          option={option}
          style={{ height: 'calc(100% - 36px)', minHeight: 140 }}
          opts={{ renderer: 'svg' }}
          notMerge
          lazyUpdate
        />
      )}
    </div>
  );
};

export default TrendChartCard;
