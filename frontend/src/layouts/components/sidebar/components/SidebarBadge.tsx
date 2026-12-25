/**
 * SidebarBadge —— 数字徽章组件
 *
 * 设计依据：任务清单任务5 + 界面设计规范 2.5 色彩语义系统
 * - count 为 0 或不存在时不渲染
 * - count > 99 显示 "99+"
 * - progress 形如 "2/5" 用于任务进度（与 count 二选一）
 * - 语义色调（tone）决定圆点与背景配色
 * - 数字变化时弹簧缩放动画（规范 6.2 Spring 物理动画）
 *
 * 配色经过灰度调和，符合规范 2.2 纯硬色禁令。
 */
import React, { useEffect, useRef, useState } from 'react';
import type { SidebarBadge as SidebarBadgeData, BadgeTone } from '../types';

interface SidebarBadgeProps {
  data: SidebarBadgeData;
}

/** 不同语义色调对应的 CSS 变量映射 */
const TONE_VARS: Record<BadgeTone, { dot: string; text: string; bg: string }> = {
  error: {
    dot: 'var(--color-error)',
    text: 'var(--color-error)',
    bg: 'var(--color-error-bg)',
  },
  warning: {
    dot: 'var(--color-warning)',
    text: 'var(--color-warning)',
    bg: 'var(--color-warning-bg)',
  },
  info: {
    dot: 'var(--color-info)',
    text: 'var(--color-info)',
    bg: 'var(--color-info-bg)',
  },
  success: {
    dot: 'var(--color-success)',
    text: 'var(--color-success)',
    bg: 'var(--color-success-bg)',
  },
};

/** 数字格式化：>99 显示 99+ */
const formatCount = (count: number): string => {
  if (count > 99) return '99+';
  return String(count);
};

const SidebarBadge: React.FC<SidebarBadgeProps> = ({ data }) => {
  const { count, progress, tone } = data;

  // 数值变化时触发弹簧缩放动画
  const [pulse, setPulse] = useState(false);
  const prevCountRef = useRef<number | undefined>(count);
  useEffect(() => {
    if (prevCountRef.current !== count) {
      prevCountRef.current = count;
      setPulse(true);
      const t = window.setTimeout(() => setPulse(false), 320);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [count]);

  // 0 或不存在则不渲染
  if ((count === undefined || count === 0) && !progress) {
    return null;
  }

  const vars = TONE_VARS[tone];
  const display = progress ?? (count !== undefined ? formatCount(count) : '');
  const isProgress = Boolean(progress);

  return (
    <span
      className={`sidebar-badge${isProgress ? ' sidebar-badge--progress' : ''}${pulse ? ' sidebar-badge--pulse' : ''}`}
      style={
        {
          '--badge-dot': vars.dot,
          '--badge-text': vars.text,
          '--badge-bg': vars.bg,
        } as React.CSSProperties
      }
      aria-label={isProgress ? `进度 ${display}` : `${display} 条未读`}
    >
      {!isProgress && <span className="sidebar-badge__dot" aria-hidden="true" />}
      <span className="sidebar-badge__text">{display}</span>
    </span>
  );
};

export default SidebarBadge;
