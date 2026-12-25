/**
 * 大数字卡片（任务2.3 - 大数字卡片）
 *
 * 展示核心指标：当前值 + 同比变化 + 单位
 * 多指标网格布局（最多 5 个指标）
 *
 * 设计规范：
 *   - 浅色基底 #FAF9F7（规范 2.1）
 *   - 无边框，靠阴影区分（规范 7.1）
 *   - 大数字使用渐变色文字（任务2.5 spec）
 *   - Spring 动效（卡片入场）
 */
import React from 'react';
import { Typography } from 'antd';
import Icon from '@/components/Icon';
import type { IconName } from '@/components/Icon';
import type { DashboardCardProps, MetricValue } from './types';

/** 同比变化颜色 — 涨用柔和青绿，跌用柔和珊瑚（规范 2.5 色彩语义） */
function getChangeColor(change?: number): string {
  if (change === undefined) return 'var(--text-tertiary, #8E8D89)';
  if (change > 0) return 'var(--success-color, #6FAF9B)';
  if (change < 0) return 'var(--error-color, #E85D5D)';
  return 'var(--text-tertiary, #8E8D89)';
}

/** 同比变化箭头 + 百分比文案 */
function renderChange(change?: number): string {
  if (change === undefined) return '';
  const arrow = change > 0 ? '↑' : change < 0 ? '↓' : '—';
  return `${arrow} ${Math.abs(change).toFixed(1)}%`;
}

/** 单个指标项 */
const MetricItem: React.FC<{ metric: MetricValue }> = ({ metric }) => {
  const iconName = (metric.icon ?? 'ChartBar') as IconName;
  return (
    <div className="metric-card__item">
      <div className="metric-card__icon" aria-hidden="true">
        <Icon name={iconName} size={16} />
      </div>
      <div className="metric-card__body">
        <div className="metric-card__label">{metric.label}</div>
        <div className="metric-card__value-row">
          <span className="metric-card__value">
            {metric.value.toLocaleString('zh-CN')}
            {metric.unit && <span className="metric-card__unit">{metric.unit}</span>}
          </span>
          {metric.change !== undefined && (
            <span
              className="metric-card__change"
              style={{ color: getChangeColor(metric.change) }}
            >
              {renderChange(metric.change)}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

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

const BigNumberCard: React.FC<DashboardCardProps> = ({ config, data, loading }) => {
  const metrics = data && data.cardType === 'big-number' ? data.metrics : [];
  // 空数据判定：data 为 null（后端返回空）或 metrics 数组为空
  const isEmpty = !loading && (!data || metrics.length === 0);
  return (
    <div className="metric-card">
      <div className="metric-card__header">
        <span className="metric-card__title">{config.title}</span>
        <span className="metric-card__dimension-tag">{config.dimension}</span>
      </div>
      {loading ? (
        <div className="metric-card__skeleton">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="metric-card__skeleton-item" />
          ))}
        </div>
      ) : isEmpty ? (
        <EmptyState message="暂无数据，稍后再试" />
      ) : (
        <div className="metric-card__grid">
          {metrics.map((m) => (
            <MetricItem key={m.key} metric={m} />
          ))}
        </div>
      )}
    </div>
  );
};

export default BigNumberCard;
