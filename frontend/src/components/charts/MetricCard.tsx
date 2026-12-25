/**
 * 指标卡片组件（Task 33 SubTask 33.3）
 *
 * 用于展示单个核心指标：数值 + 标题 + 环比/同比变化 + 迷你趋势线。
 * 设计遵循《界面设计规范.md》第四章纸张质感（4.7）与第三章非对称构图。
 *
 * 数据来源：spec platform-comprehensive-upgrade-v2 Task 33.3
 * 截止时间：2026-07-16
 */
import React, { useMemo } from 'react';
import { ArrowUp, ArrowDown } from 'lucide-react';

export interface MetricCardProps {
  /** 指标标题 */
  title: string;
  /** 指标数值（已格式化的字符串，如 "12,345" 或 "98.2%"） */
  value: string;
  /** 单位（可选，如 "次"、"%"） */
  unit?: string;
  /** 环比变化百分比（正数表示上升，负数表示下降） */
  change?: number;
  /** 变化标签（如 "环比"、"同比"），默认 "环比" */
  changeLabel?: string;
  /** 迷你趋势数据（数值数组，用于绘制 sparkline） */
  sparkline?: number[];
  /** 自定义类名 */
  className?: string;
  /** 自定义内联样式 */
  style?: React.CSSProperties;
}

const MetricCard: React.FC<MetricCardProps> = ({
  title,
  value,
  unit,
  change,
  changeLabel = '环比',
  sparkline,
  className,
  style,
}) => {
  // 计算 sparkline 路径（归一化到 100x32 的画布）
  const sparklinePath = useMemo(() => {
    if (!sparkline || sparkline.length < 2) return null;
    const min = Math.min(...sparkline);
    const max = Math.max(...sparkline);
    const range = max - min || 1;
    const step = 100 / (sparkline.length - 1);
    return sparkline
      .map((v, i) => {
        const x = i * step;
        const y = 32 - ((v - min) / range) * 28 - 2;
        return `${i === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`;
      })
      .join(' ');
  }, [sparkline]);

  const isPositive = change !== undefined && change >= 0;
  const changeColor = isPositive ? '#5B8C5A' : '#E85D5D';

  return (
    <div
      className={className}
      style={{
        background: '#FAF9F7',
        borderRadius: 16,
        padding: '20px 24px',
        boxShadow: '0 1px 3px rgba(26, 26, 30, 0.04), 0 1px 2px rgba(26, 26, 30, 0.03)',
        border: '1px solid rgba(232, 231, 227, 0.6)',
        ...style,
      }}
    >
      <div style={{ fontSize: 13, color: '#6B6A66', marginBottom: 8 }}>{title}</div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
        <span
          style={{
            fontSize: 30,
            fontWeight: 600,
            color: '#1A1A1E',
            fontFamily: "'SF Mono', 'Monaco', 'Consolas', monospace",
            lineHeight: 1.2,
          }}
        >
          {value}
        </span>
        {unit && <span style={{ fontSize: 14, color: '#8E8D89' }}>{unit}</span>}
      </div>
      {(change !== undefined || sparklinePath) && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 12 }}>
          {change !== undefined && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12 }}>
              <span style={{ color: '#8E8D89' }}>{changeLabel}</span>
              <span style={{ color: changeColor, display: 'inline-flex', alignItems: 'center', fontWeight: 500 }}>
                {isPositive ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
                {Math.abs(change).toFixed(1)}%
              </span>
            </div>
          )}
          {sparklinePath && (
            <svg width="100" height="32" viewBox="0 0 100 32" fill="none" aria-hidden="true">
              <path d={sparklinePath} stroke="#4A6FA5" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
              <path d={`${sparklinePath} L 100 32 L 0 32 Z`} fill="#4A6FA5" fillOpacity="0.08" />
            </svg>
          )}
        </div>
      )}
    </div>
  );
};

export default MetricCard;
