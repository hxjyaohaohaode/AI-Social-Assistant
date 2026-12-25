/**
 * 进度环卡片（任务2.3 - 进度环卡片）
 *
 * 使用 ECharts gauge 渲染环形进度，展示完成率/转化率
 * 柔和青绿色（规范 2.5 色彩语义）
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
      minHeight: 180,
    }}
  >
    <Icon name="Inbox" size={32} color="#B5B4B0" />
    <Typography.Text type="secondary" style={{ fontSize: 13 }}>
      {message}
    </Typography.Text>
  </div>
);

const ProgressRingCard: React.FC<DashboardCardProps> = ({ config, data, loading }) => {
  const percent = data && data.cardType === 'progress-ring' ? data.percent : 0;
  const subtitle = data && data.cardType === 'progress-ring' ? data.subtitle : undefined;
  const title = data && data.cardType === 'progress-ring' ? data.title : config.title;

  const option = useMemo(() => {
    // 柔和青绿色（任务2.5：柔和色，不纯硬色）
    const ringColor = percent >= 0.7 ? '#6FAF9B' : percent >= 0.4 ? '#D4A574' : '#E85D5D';
    return {
      series: [
        {
          type: 'gauge',
          startAngle: 90,
          endAngle: -270,
          radius: '85%',
          pointer: { show: false },
          progress: {
            show: true,
            overlap: false,
            roundCap: true,
            clip: false,
            itemStyle: { color: ringColor },
          },
          axisLine: {
            lineStyle: {
              width: 12,
              color: [[1, 'rgba(209, 208, 204, 0.25)']],
            },
          },
          splitLine: { show: false },
          axisTick: { show: false },
          axisLabel: { show: false },
          data: [{ value: Math.round(percent * 100) }],
          detail: {
            valueAnimation: true,
            fontSize: 28,
            fontWeight: 700,
            color: '#1A1A1E',
            offsetCenter: [0, 0],
            formatter: '{value}%',
          },
        },
      ],
    };
  }, [percent]);

  return (
    <div className="progress-card">
      <div className="progress-card__header">
        <span className="progress-card__title">{title}</span>
      </div>
      {loading ? (
        <div className="progress-card__skeleton" />
      ) : !data ? (
        <EmptyState message="暂无转化数据" />
      ) : (
        <div className="progress-card__body">
          <AutoChart
            option={option}
            style={{ height: 180, width: '100%' }}
            opts={{ renderer: 'svg' }}
            notMerge
            lazyUpdate
          />
          {subtitle && <div className="progress-card__subtitle">{subtitle}</div>}
        </div>
      )}
    </div>
  );
};

export default ProgressRingCard;
