/**
 * SuspenseWrapper —— 统一 Suspense 包装器
 *
 * 设计意图（依据《界面设计规范.md》第六章 动效与微交互）：
 *   1. 统一封装 React.Suspense + fallback，避免每个调用点重复样板代码
 *   2. 提供三种预设 fallback（spin / skeleton / inline）适配不同场景
 *   3. 支持自定义 fallback，保留最大灵活性
 *   4. fallback 视觉风格与 RouteLoading 一致（设计令牌统一）
 *
 * 与 utils/performance.tsx AsyncBoundary 的关系：
 *   - AsyncBoundary 为基础版（仅文本 fallback）
 *   - SuspenseWrapper 为增强版（多 fallback 预设 + antd 组件 + 设计令牌）
 *   - 新代码推荐使用本组件
 *
 * 使用方式：
 *   <SuspenseWrapper variant="spin">
 *     <LazyComponent />
 *   </SuspenseWrapper>
 *
 * 信息时效：截至 2026-07-19
 */
import React, { Suspense } from 'react';
import { Skeleton, Spin } from 'antd';
import type { ReactNode } from 'react';
import { spring, duration } from '@/theme/tokens';

/** Fallback 视觉变体 */
export type SuspenseFallbackVariant = 'spin' | 'skeleton' | 'inline';

export interface SuspenseWrapperProps {
  /** 子节点（懒加载组件） */
  children: ReactNode;
  /** Fallback 视觉变体（默认 spin） */
  variant?: SuspenseFallbackVariant;
  /** 自定义 fallback（覆盖 variant） */
  fallback?: ReactNode;
  /** Spin 变体的提示文案 */
  tip?: string;
  /** 容器高度（仅 spin/skeleton 生效，默认 200） */
  height?: number | string;
  /** 骨架行数（仅 skeleton 变体生效，默认 3） */
  skeletonRows?: number;
}

/** Spin 变体 — 居中 Spin + 文案 */
function SpinFallback({ tip, height }: { tip: string; height: number | string }): JSX.Element {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        height,
        minHeight: typeof height === 'number' ? height : 200,
        color: 'var(--color-text-tertiary, #8E8D89)',
        fontSize: 13,
        transition: `opacity ${duration.small}ms ${spring.medium}`,
      }}
      role="status"
      aria-busy="true"
      aria-live="polite"
    >
      <Spin size="small" style={{ marginRight: 12 }} />
      <span>{tip}</span>
    </div>
  );
}

/** Skeleton 变体 — 模拟卡片列表骨架 */
function SkeletonFallback({
  rows,
  height,
}: {
  rows: number;
  height: number | string;
}): JSX.Element {
  return (
    <div
      style={{
        padding: 24,
        height,
        minHeight: typeof height === 'number' ? height : 200,
      }}
      role="status"
      aria-busy="true"
      aria-live="polite"
    >
      {Array.from({ length: rows }).map((_, idx) => (
        <Skeleton
          key={idx}
          active
          title={{ width: ['60%', '75%', '55%'][idx % 3] }}
          paragraph={{ rows: 1, width: '40%' }}
          style={{ marginBottom: 16 }}
        />
      ))}
    </div>
  );
}

/** Inline 变体 — 极简内联（用于按钮内/小图标位） */
function InlineFallback(): JSX.Element {
  return (
    <Spin size="small" />
  );
}

/** 根据变体选择默认 fallback */
function renderDefaultFallback(
  variant: SuspenseFallbackVariant,
  tip: string,
  height: number | string,
  skeletonRows: number,
): ReactNode {
  switch (variant) {
    case 'spin':
      return <SpinFallback tip={tip} height={height} />;
    case 'skeleton':
      return <SkeletonFallback rows={skeletonRows} height={height} />;
    case 'inline':
      return <InlineFallback />;
    default:
      return <SpinFallback tip={tip} height={height} />;
  }
}

const SuspenseWrapper: React.FC<SuspenseWrapperProps> = ({
  children,
  variant = 'spin',
  fallback,
  tip = '加载中…',
  height = 200,
  skeletonRows = 3,
}) => {
  const resolvedFallback = fallback ?? renderDefaultFallback(variant, tip, height, skeletonRows);
  return <Suspense fallback={resolvedFallback}>{children}</Suspense>;
};

export default SuspenseWrapper;
