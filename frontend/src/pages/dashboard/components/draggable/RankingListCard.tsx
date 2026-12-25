/**
 * 排行榜卡片（任务2.3 - 排行榜卡片）
 *
 * 展示 Top 5 列表，条形宽度按比值显示
 * Spring 入场动效（依次展开）
 */
import React from 'react';
import { Typography } from 'antd';
import Icon from '@/components/Icon';
import type { DashboardCardProps, RankingItem } from './types';

/** 取排名对应的渐变色（柔和色系，规范 2.5） */
function getRankColor(rank: number): string {
  const colors = ['#4A6FA5', '#5B7DB1', '#6FAF9B', '#D4A574', '#8E8D89'];
  return colors[rank] ?? '#8E8D89';
}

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

const RankingRow: React.FC<{ item: RankingItem; rank: number; index: number }> = ({
  item,
  rank,
  index,
}) => {
  const color = getRankColor(rank);
  const ratio = item.ratio ?? (item.value > 0 ? 1 / (rank + 1) : 0);
  return (
    <div
      className="ranking-card__row"
      style={{
        animationDelay: `${index * 60}ms`,
      }}
    >
      <div className="ranking-card__rank" style={{ color }}>
        {rank + 1}
      </div>
      <div className="ranking-card__content">
        <div className="ranking-card__label">{item.label}</div>
        <div className="ranking-card__bar-wrapper">
          <div
            className="ranking-card__bar"
            style={{
              width: `${Math.max(ratio * 100, 8)}%`,
              background: `linear-gradient(90deg, ${color} 0%, ${color}99 100%)`,
            }}
          />
        </div>
      </div>
      <div className="ranking-card__value">{item.value.toLocaleString('zh-CN')}</div>
    </div>
  );
};

const RankingListCard: React.FC<DashboardCardProps> = ({ config, data, loading }) => {
  const items = data && data.cardType === 'ranking' ? data.items : [];
  const title = data && data.cardType === 'ranking' ? data.title : config.title;
  return (
    <div className="ranking-card">
      <div className="ranking-card__header">
        <span className="ranking-card__title">{title}</span>
      </div>
      {loading ? (
        <div className="ranking-card__skeleton">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="ranking-card__skeleton-row" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState message="暂无排行数据" />
      ) : (
        <div className="ranking-card__list">
          {items.slice(0, 5).map((item, idx) => (
            <RankingRow key={item.id} item={item} rank={idx} index={idx} />
          ))}
        </div>
      )}
    </div>
  );
};

export default RankingListCard;
