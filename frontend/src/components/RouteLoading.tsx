/**
 * RouteLoading —— 路由级 Loading 骨架屏
 *
 * 设计意图（依据《界面设计规范.md》第六章 动效与微交互）：
 *   1. 路由切换时显示全屏骨架，避免用户面对空白屏幕
 *   2. 顶部导航骨架 + 内容区卡片骨架，模拟真实页面结构
 *   3. 居中 Spin + 品牌 Logo，传递"加载中"的明确反馈
 *   4. 渐进式入场动画（错峰展开），避免骨架突兀出现
 *
 * 使用方式：
 *   Umi 4 通过 src/loading.tsx 约定实现全局加载组件，由该文件导入并渲染 <RouteLoading />。
 *   注：Umi 4 不支持顶层 loading 配置，路由级 loading 字段为字符串标识符（非组件路径）。
 *
 * 信息时效：截至 2026-07-30
 */
import React, { useEffect, useState } from 'react';
import { Skeleton, Spin } from 'antd';
import { spring, duration } from '@/theme/tokens';

/** 路由加载骨架屏 Props（保留扩展空间） */
export interface RouteLoadingProps {
  /** 自定义提示文案 */
  tip?: string;
}

/** 单个骨架卡片配置 */
interface SkeletonCardConfig {
  key: string;
  width: string;
  height: number;
}

/** 预设 6 个错落的卡片宽度，模拟真实网格 */
const CARD_PRESETS: SkeletonCardConfig[] = [
  { key: 'card-1', width: '60%', height: 180 },
  { key: 'card-2', width: '75%', height: 220 },
  { key: 'card-3', width: '55%', height: 160 },
  { key: 'card-4', width: '80%', height: 240 },
  { key: 'card-5', width: '65%', height: 200 },
  { key: 'card-6', width: '70%', height: 190 },
];

/** 顶部导航骨架样式 */
const headerStyle: React.CSSProperties = {
  height: 64,
  padding: '0 24px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  background: 'var(--color-bg-primary, #FAF9F7)',
  borderBottom: '1px solid var(--color-border-subtle, #E8E7E3)',
};

/** 主内容区样式 */
const mainStyle: React.CSSProperties = {
  flex: 1,
  padding: '32px 32px',
  maxWidth: 1200,
  width: '100%',
  margin: '0 auto',
};

/** 浮层状态指示器样式（玻璃质感） */
const statusStyle: React.CSSProperties = {
  position: 'fixed',
  bottom: 32,
  right: 32,
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  padding: '12px 20px',
  borderRadius: 24,
  background: 'var(--glass-bg, rgba(250, 249, 247, 0.72))',
  backdropFilter: 'blur(var(--glass-blur, 16px))',
  boxShadow: 'var(--shadow-float, 0 4px 12px rgba(26,26,30,0.06))',
  color: 'var(--color-text-secondary, #6B6A66)',
  fontSize: 13,
  zIndex: 1000,
};

/** 容器样式 */
const containerStyle = (mounted: boolean): React.CSSProperties => ({
  display: 'flex',
  flexDirection: 'column' as const,
  minHeight: '100vh',
  background: 'var(--color-bg-secondary, #F7F8FA)',
  opacity: mounted ? 1 : 0,
  transition: `opacity ${duration.small}ms ${spring.medium}`,
});

/** 单个骨架卡片（错落高度，错峰入场） */
const SkeletonCard: React.FC<{ config: SkeletonCardConfig; delay: number }> = ({
  config,
  delay,
}) => {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), delay);
    return () => window.clearTimeout(timer);
  }, [delay]);

  return (
    <div
      style={{
        opacity: visible ? 1 : 0,
        transform: visible ? 'translateY(0)' : 'translateY(8px)',
        transition: `opacity ${duration.small}ms ${spring.medium}, transform ${duration.small}ms ${spring.medium}`,
        marginBottom: 16,
        height: config.height,
      }}
      aria-hidden="true"
    >
      <Skeleton
        active
        title={{ width: config.width }}
        paragraph={{ rows: 2, width: ['90%', '50%'] }}
      />
    </div>
  );
};

/** 顶部导航骨架 */
const HeaderSkeleton: React.FC = () => (
  <header style={headerStyle}>
    <Skeleton.Input active size="small" style={{ width: 200 }} />
    <Skeleton.Input active size="small" style={{ width: 320 }} />
  </header>
);

/** 主内容区骨架（标题 + 卡片网格） */
const ContentSkeleton: React.FC = () => (
  <main style={mainStyle}>
    <div style={{ marginBottom: 32 }}>
      <Skeleton active title={{ width: '30%' }} paragraph={{ rows: 1, width: '50%' }} />
    </div>
    <div>
      {CARD_PRESETS.map((config, idx) => (
        <SkeletonCard key={config.key} config={config} delay={idx * 60} />
      ))}
    </div>
  </main>
);

/** 浮层状态指示器（Spin + 文案） */
const StatusIndicator: React.FC<{ tip: string }> = ({ tip }) => (
  <div style={statusStyle} role="status" aria-live="polite">
    <Spin size="small" />
    <span>{tip}</span>
  </div>
);

const RouteLoading: React.FC<RouteLoadingProps> = ({ tip = '加载中…' }) => {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => setMounted(true));
    return () => window.cancelAnimationFrame(raf);
  }, []);

  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      style={containerStyle(mounted)}
    >
      <HeaderSkeleton />
      <ContentSkeleton />
      <StatusIndicator tip={tip} />
    </div>
  );
};

export default RouteLoading;
