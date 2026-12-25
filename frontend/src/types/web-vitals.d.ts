/**
 * web-vitals 类型声明（fallback）
 *
 * 设计意图：
 *   1. 当项目未安装 web-vitals 包时，提供最小化的类型声明以保证 TypeScript 编译通过
 *   2. 当项目安装 web-vitals 包后，TypeScript 自动优先使用包内置的类型定义
 *   3. 不使用 any，所有类型严格定义
 *
 * 信息时效：截至 2026-07-19，基于 web-vitals v4 官方 API
 * 来源：https://github.com/GoogleChrome/web-vitals/blob/main/src/types/base.ts
 */

declare module 'web-vitals' {
  /** 性能指标评分等级 */
  export type Rating = 'good' | 'needs-improvement' | 'poor';

  /** 性能指标（web-vitals 通用结构） */
  export interface Metric {
    /** 指标名称（LCP / FID / CLS / FCP / TTFB / INP） */
    name: string;
    /** 指标值 */
    value: number;
    /** 评分等级 */
    rating: Rating;
    /** 唯一标识（每次采集生成） */
    id: string;
    /** 与上次值的差值（用于 CLS 累积计算） */
    delta: number;
    /** 关联的 PerformanceEntry 条目 */
    entries: PerformanceEntry[];
    /** 采集类型（event / final） */
    navigationType?: string;
  }

  /** 指标回调函数类型 */
  export type MetricCallback = (metric: Metric) => void;

  /** LCP（Largest Contentful Paint）—— 最大内容渲染时间 */
  export function onLCP(callback: MetricCallback, options?: { reportAllChanges?: boolean }): void;

  /** FID（First Input Delay）—— 首次输入延迟（已被 INP 取代，保留兼容） */
  export function onFID(callback: MetricCallback, options?: { reportAllChanges?: boolean }): void;

  /** CLS（Cumulative Layout Shift）—— 累积布局偏移 */
  export function onCLS(callback: MetricCallback, options?: { reportAllChanges?: boolean }): void;

  /** FCP（First Contentful Paint）—— 首次内容渲染 */
  export function onFCP(callback: MetricCallback, options?: { reportAllChanges?: boolean }): void;

  /** TTFB（Time to First Byte）—— 首字节时间 */
  export function onTTFB(callback: MetricCallback, options?: { reportAllChanges?: boolean }): void;

  /** INP（Interaction to Next Paint）—— 交互到下一帧渲染（2024 替代 FID） */
  export function onINP(callback: MetricCallback, options?: { reportAllChanges?: boolean }): void;
}
