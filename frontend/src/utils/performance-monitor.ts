/**
 * Web Vitals 性能监控
 *
 * 设计意图：
 *   1. 采集 LCP / FID / CLS / FCP / TTFB / INP 六大核心 Web Vitals 指标
 *   2. 通过 navigator.sendBeacon 上报到后端 /api/metrics/web-vitals
 *   3. 采集时机对齐浏览器渲染节奏，不影响用户交互
 *
 * 验收标准（依据《顺势而为智能体规则.md》：Lighthouse ≥ 90）
 *   - LCP ≤ 2500ms（Good）
 *   - FID ≤ 100ms（Good）
 *   - CLS ≤ 0.1（Good）
 *   - INP ≤ 200ms（Good）
 *
 * 信息时效：截至 2026-07-19，基于 web-vitals v4 官方 API
 * 来源：https://github.com/GoogleChrome/web-vitals
 */
import type { Metric } from 'web-vitals';

/**
 * 性能指标类型（覆盖 Web Vitals 全部 6 项）
 */
export type VitalName = 'LCP' | 'FID' | 'CLS' | 'FCP' | 'TTFB' | 'INP';

/**
 * 性能指标评分等级
 * - good：达到 Good 阈值
 * - needs-improvement：达到 Needs Improvement 阈值
 * - poor：低于 Needs Improvement 阈值
 */
export type VitalRating = 'good' | 'needs-improvement' | 'poor';

/**
 * 单次性能指标采集结果
 */
export interface VitalMetric {
  name: VitalName;
  value: number;
  rating: VitalRating;
  id: string;
  // 采集时间（用于排序与去重）
  timestamp: number;
  // 页面路径（用于区分不同路由的指标）
  pathname: string;
}

/**
 * 性能指标阈值表（依据 Google Web Vitals 官方建议）
 */
export const VITAL_THRESHOLDS: Record<VitalName, { good: number; poor: number }> = {
  LCP: { good: 2500, poor: 4000 },
  FID: { good: 100, poor: 300 },
  CLS: { good: 0.1, poor: 0.25 },
  FCP: { good: 1800, poor: 3000 },
  TTFB: { good: 800, poor: 1800 },
  INP: { good: 200, poor: 500 },
};

/**
 * 根据指标值计算评分等级
 */
export function rateVital(name: VitalName, value: number): VitalRating {
  const threshold = VITAL_THRESHOLDS[name];
  if (value <= threshold.good) return 'good';
  if (value <= threshold.poor) return 'needs-improvement';
  return 'poor';
}

/**
 * 上报队列：批量上报减少请求数
 */
const reportQueue: VitalMetric[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
const FLUSH_INTERVAL = 5000; // 5 秒批量上报一次
const MAX_QUEUE_SIZE = 10; // 队列满 10 条立即上报

/**
 * 上报性能指标到后端
 *
 * 设计意图：使用 sendBeacon 而非 fetch，原因：
 *   1. 页面卸载时 fetch 可能被取消，sendBeacon 保证送达
 *   2. sendBeacon 不阻塞主线程，对用户无感
 *   3. 浏览器自动调度，不与业务请求争抢带宽
 */
function flushQueue(): void {
  if (reportQueue.length === 0) return;

  const batch = reportQueue.splice(0, reportQueue.length);
  const payload = JSON.stringify({
    metrics: batch,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
    viewport: typeof window !== 'undefined'
      ? { width: window.innerWidth, height: window.innerHeight }
      : null,
  });

  // sendBeacon 限制：单次最多 64KB，超过则降级为 fetch
  if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
    const blob = new Blob([payload], { type: 'application/json' });
    const success = navigator.sendBeacon('/api/metrics/web-vitals', blob);
    if (success) return;
  }

  // 降级：使用 fetch + keepalive（兼容性更好）
  void fetch('/api/metrics/web-vitals', {
    method: 'POST',
    body: payload,
    headers: { 'Content-Type': 'application/json' },
    keepalive: true,
    credentials: 'same-origin',
  }).catch(() => {
    // 静默失败：性能上报失败不影响业务
  });
}

/**
 * 入队性能指标（达到阈值自动批量上报）
 */
function enqueueMetric(metric: VitalMetric): void {
  reportQueue.push(metric);

  if (reportQueue.length >= MAX_QUEUE_SIZE) {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    flushQueue();
    return;
  }

  if (!flushTimer) {
    flushTimer = setTimeout(() => {
      flushTimer = null;
      flushQueue();
    }, FLUSH_INTERVAL);
  }
}

/**
 * 处理 web-vitals 库回调
 */
function handleVital(metric: Metric): void {
  const vitalMetric: VitalMetric = {
    name: metric.name as VitalName,
    value: metric.value,
    rating: metric.rating as VitalRating,
    id: metric.id,
    timestamp: Date.now(),
    pathname: typeof window !== 'undefined' ? window.location.pathname : '/',
  };

  // 阈值超限告警：poor / needs-improvement 等级均告警（任务6.1增强）
  // 依据：性能监控要求"超过阈值时console.warn"，所有环境均输出便于线上排查
  if (vitalMetric.rating !== 'good') {
    const threshold = VITAL_THRESHOLDS[vitalMetric.name];
    console.warn(
      `[Web Vitals] ⚠️ ${vitalMetric.name}=${vitalMetric.value.toFixed(2)} (${vitalMetric.rating})`,
      `阈值 good≤${threshold.good} / poor≥${threshold.poor}`,
      `路径: ${vitalMetric.pathname}`,
    );
  } else if (typeof process !== 'undefined' && process.env.NODE_ENV !== 'production') {
    console.debug('[Web Vitals]', vitalMetric.name, vitalMetric.value, vitalMetric.rating);
  }

  enqueueMetric(vitalMetric);
}

/**
 * 初始化 Web Vitals 监控
 *
 * 设计意图：动态导入 web-vitals 库，避免在首屏加载时占用 bundle 体积
 * 调用时机：在 BasicLayout 挂载后调用，确保不阻塞首屏渲染
 */
export async function initWebVitals(): Promise<void> {
  if (typeof window === 'undefined') return;

  try {
    const webVitals = await import('web-vitals');
    // web-vitals v4 API：onLCP / onFID / onCLS / onFCP / onTTFB / onINP
    webVitals.onLCP(handleVital);
    webVitals.onFID(handleVital);
    webVitals.onCLS(handleVital);
    webVitals.onFCP(handleVital);
    webVitals.onTTFB(handleVital);
    webVitals.onINP(handleVital);
  } catch (error) {
    console.warn('[Web Vitals] 初始化失败（库未安装或加载失败）', error);
  }
}

/**
 * 页面卸载前强制 flush，确保最后一批指标不丢失
 */
export function flushOnUnload(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushQueue();
    }
  });
  window.addEventListener('pagehide', flushQueue);
}

/**
 * 性能指标统计 Hook（用于在 React DevTools 中查看）
 *
 * 设计意图：在开发环境提供实时指标查看能力，便于性能调优
 */
export function useVitalsReport(): {
  getSnapshot: () => VitalMetric[];
} {
  const getSnapshot = (): VitalMetric[] => [...reportQueue];
  return { getSnapshot };
}
