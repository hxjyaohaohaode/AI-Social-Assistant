import React from 'react';
import { Skeleton } from 'antd';
import { TrendingUp, TrendingDown, Minus } from 'lucide-react';
import type { PlatformAccount, AccountStatus } from '@/types/account';
import './HealthOverviewCards.less';

/**
 * 账号健康总览 Bento 卡组（监控页视觉重构）
 *
 * 设计意图（界面设计规范）：
 *   - 3.4 Bento Grid：1 大（健康账号 + 趋势微标 + 状态分布条）+ 3 小（态分布 / 今日降级 / 告警）非对称错落
 *   - 7.1 无边框：近白基底 + 1px 透明微边 + 纸张阴影，禁 antd Card 默认边框
 *   - 6.4 渐进式动效：4 卡错峰入场（0/50/100/150ms）
 *   - 2.5 色彩语义：状态色全部使用功能色浅底/深字，无纯硬色
 */

export interface ActiveTrend {
  dir: 'up' | 'down' | 'flat';
  delta: number;
}

interface HealthOverviewCardsProps {
  loading: boolean;
  accounts: PlatformAccount[];
  /** 今日触发的兜底降级数 */
  todayFallbackCount: number;
  /** 最近窗口内触发降级总数（兜底事件拉取上限内） */
  triggeredCount: number;
  /** 凭证过期告警数（expired 账号） */
  alertCount: number;
  /** 健康账号趋势（较上一次轮询），首屏为 null */
  activeTrend: ActiveTrend | null;
}

/** 状态 → 展示配置（色彩取自 tokens functional 两档约定） */
const STATUS_META: Array<{ key: AccountStatus; label: string; bar: string; deep: string }> = [
  { key: 'active', label: '健康', bar: 'var(--color-success, #6faf9b)', deep: '#3d7a6e' },
  { key: 'disabled', label: '禁用', bar: 'var(--color-warning, #d4a574)', deep: '#8b6210' },
  { key: 'banned', label: '封禁', bar: 'var(--color-error, #e85d5d)', deep: '#c73e3e' },
  { key: 'expired', label: '过期', bar: '#b5b4b0', deep: '#525150' },
  { key: 'warning', label: '预警', bar: 'var(--color-info, #5b7db1)', deep: '#3f5f8f' },
];

/** 骨架统计位（与原 StatisticSkeleton 同源：标题条 + 数字块，仅 opacity 动画保 60fps） */
const CardSkeleton: React.FC<{ large?: boolean }> = ({ large }) => (
  <div aria-busy="true">
    <Skeleton.Button active size="small" block style={{ height: 14, maxWidth: 88, marginBottom: 12 }} />
    <Skeleton.Button active size="small" style={{ height: large ? 44 : 30, width: large ? 96 : 76 }} />
  </div>
);

const TrendBadge: React.FC<{ trend: ActiveTrend | null }> = ({ trend }) => {
  if (!trend) return null;
  const icon = trend.dir === 'up' ? <TrendingUp size={13} /> : trend.dir === 'down' ? <TrendingDown size={13} /> : <Minus size={13} />;
  const text = trend.dir === 'flat' ? '持平' : `${trend.dir === 'up' ? '+' : '-'}${trend.delta} 较上轮`;
  return (
    <span className={`monitoring-trend monitoring-trend--${trend.dir}`}>
      {icon}
      {text}
    </span>
  );
};

const HealthOverviewCards: React.FC<HealthOverviewCardsProps> = ({
  loading,
  accounts,
  todayFallbackCount,
  triggeredCount,
  alertCount,
  activeTrend,
}) => {
  const counts = accounts.reduce(
    (acc, a) => {
      acc[a.accountStatus] = (acc[a.accountStatus] || 0) + 1;
      return acc;
    },
    {} as Record<AccountStatus, number>,
  );
  const total = accounts.length || 0;
  const active = counts.active || 0;
  const avgHealth = total
    ? Math.round(accounts.reduce((sum, a) => sum + (a.healthScore || 0), 0) / total)
    : 0;

  const segs = STATUS_META.filter((s) => (counts[s.key] || 0) > 0);

  return (
    <div className="monitoring-bento">
      <section className="monitoring-card monitoring-card--hero" aria-label="健康账号总览">
        {loading ? (
          <CardSkeleton large />
        ) : (
          <>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span className="monitoring-card__label">健康账号</span>
              <TrendBadge trend={activeTrend} />
            </div>
            <div>
              <span className="monitoring-card__value monitoring-card__value--lg" style={{ color: '#3d7a6e' }}>
                {active}
              </span>
              <span className="monitoring-caption" style={{ marginLeft: 8 }}>
                / {total} 个账号 · 平均健康分 {avgHealth}
              </span>
              <div className="monitoring-dist-bar" role="img" aria-label={segs.map((s) => `${s.label} ${counts[s.key]}`).join('，')}>
                {segs.map((s) => (
                  <div
                    key={s.key}
                    className="monitoring-dist-bar__seg"
                    style={{ width: `${((counts[s.key] || 0) / total) * 100}%`, background: s.bar }}
                  />
                ))}
              </div>
              <div className="monitoring-legend">
                {segs.map((s) => (
                  <span key={s.key}>
                    <i className="monitoring-legend__dot" style={{ background: s.bar }} />
                    {s.label} {counts[s.key]}
                  </span>
                ))}
              </div>
            </div>
          </>
        )}
      </section>
      <section className="monitoring-card monitoring-card--dist" aria-label="账号状态分布">
        {loading ? (
          <CardSkeleton />
        ) : (
          <>
            <span className="monitoring-card__label">账号态分布</span>
            <div className="monitoring-card__value">{total - active}</div>
            <div className="monitoring-mini-rows">
              {STATUS_META.slice(1).map((s) => (
                <div key={s.key} className="monitoring-mini-row">
                  <span>
                    <i className="monitoring-legend__dot" style={{ background: s.bar }} />
                    {s.label}
                  </span>
                  <span className="monitoring-mini-row-value">{counts[s.key] || 0}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </section>
      <section className="monitoring-card monitoring-card--degrade" aria-label="今日降级">
        {loading ? (
          <CardSkeleton />
        ) : (
          <>
            <span className="monitoring-card__label">今日降级</span>
            <div className="monitoring-card__value" style={{ color: triggeredCount > 0 ? '#8b6210' : undefined }}>
              {todayFallbackCount}
            </div>
            <div className="monitoring-caption">最近窗口触发 {triggeredCount} 次</div>
          </>
        )}
      </section>
      <section className="monitoring-card monitoring-card--alert" aria-label="凭证过期告警">
        {loading ? (
          <CardSkeleton />
        ) : (
          <>
            <span className="monitoring-card__label">告警数</span>
            <div className="monitoring-card__value" style={{ color: alertCount > 0 ? '#c73e3e' : undefined }}>
              {alertCount}
            </div>
            <div className="monitoring-caption">
              {alertCount > 0 ? '存在凭证过期账号，需尽快处理' : '暂无凭证过期，矩阵运行平稳'}
            </div>
          </>
        )}
      </section>
    </div>
  );
};

export default HealthOverviewCards;
