/**
 * 路由性能监控（任务6.2）
 *
 * 设计意图：
 *   1. 记录每个路由的加载时间（路由切换 -> 首次渲染完成）
 *   2. 记录 API 请求的响应时间（url -> method -> duration）
 *   3. 超过阈值时上报到 /api/metrics/route-performance
 *   4. 与 performance-monitor.ts 分离：本文件专注业务指标，前者专注 Web Vitals
 *
 * 与 performance-monitor.ts 的关系：
 *   - performance-monitor.ts：Web Vitals（LCP/CLS/INP/...）—— 浏览器原生指标
 *   - route-performance.ts：业务指标 —— 路由加载时长 / API 响应时长
 *   - 两者独立工作，互不干扰，互为补充
 *
 * 信息时效：截至 2026-07-19
 */

/** 路由加载时长记录 */
export interface RouteLoadMetric {
  /** 指标类型（固定为 'route_load'） */
  type: 'route_load';
  /** 路由路径 */
  pathname: string;
  /** 加载时长（毫秒） */
  duration: number;
  /** 是否超过阈值（用于后端聚合统计） */
  exceeded: boolean;
  /** 时间戳 */
  timestamp: number;
}

/** API 请求时长记录 */
export interface ApiTimingMetric {
  /** 指标类型（固定为 'api_timing'） */
  type: 'api_timing';
  /** 请求 URL */
  url: string;
  /** 请求方法 */
  method: string;
  /** 响应时长（毫秒） */
  duration: number;
  /** HTTP 状态码 */
  status: number;
  /** 是否超过阈值 */
  exceeded: boolean;
  /** 时间戳 */
  timestamp: number;
}

/** 性能指标联合类型 */
export type PerformanceMetric = RouteLoadMetric | ApiTimingMetric;

/** 阈值配置（毫秒） */
export const PERF_THRESHOLDS = {
  /** 路由加载阈值：>3000ms 视为 exceed */
  ROUTE_LOAD: 3000,
  /** API 响应阈值：>2000ms 视为 exceed */
  API_RESPONSE: 2000,
} as const;

/** 上报队列 */
const reportQueue: PerformanceMetric[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
const FLUSH_INTERVAL = 5000;
const MAX_QUEUE_SIZE = 10;

/** 阈值判断 */
function isRouteExceeded(duration: number): boolean {
  return duration > PERF_THRESHOLDS.ROUTE_LOAD;
}
function isApiExceeded(duration: number): boolean {
  return duration > PERF_THRESHOLDS.API_RESPONSE;
}

/** 上报到后端 */
function flushQueue(): void {
  if (reportQueue.length === 0) return;
  const batch = reportQueue.splice(0, reportQueue.length);
  const payload = JSON.stringify({
    metrics: batch,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
  });

  if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
    const blob = new Blob([payload], { type: 'application/json' });
    if (navigator.sendBeacon('/api/metrics/route-performance', blob)) return;
  }

  void fetch('/api/metrics/route-performance', {
    method: 'POST',
    body: payload,
    headers: { 'Content-Type': 'application/json' },
    keepalive: true,
    credentials: 'same-origin',
  }).catch(() => {
    // 静默失败
  });
}

/** 入队指标 */
function enqueue(metric: PerformanceMetric): void {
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

// ── 路由加载时长追踪 ──

/** 当前路由的开始时间戳 */
let routeStartTime: number | null = null;
/** 当前路由路径 */
let currentPathname: string | null = null;

/**
 * 路由切换开始时调用（在路由 onRouteChange / location 变化时）
 *
 * @param pathname 新路由路径
 */
export function startRouteLoad(pathname: string): void {
  if (typeof window === 'undefined') return;
  routeStartTime = performance.now();
  currentPathname = pathname;
}

/**
 * 路由加载完成时调用（在路由组件首次渲染完成后）
 *
 * @param pathname 完成的路由路径（用于校验配对）
 */
export function endRouteLoad(pathname?: string): void {
  if (typeof window === 'undefined') return;
  if (routeStartTime === null) return;
  if (pathname && currentPathname !== pathname) return;

  const duration = performance.now() - routeStartTime;
  const finalPathname = currentPathname ?? pathname ?? '/';

  // 阈值超限告警：超过阈值时 console.warn（所有环境），否则仅开发环境 console.debug
  if (isRouteExceeded(duration)) {
    console.warn(
      `[Route Perf] ⚠️ 慢路由 ${finalPathname} ${duration.toFixed(0)}ms`,
      `(阈值 ${PERF_THRESHOLDS.ROUTE_LOAD}ms)`,
    );
  } else if (typeof process !== 'undefined' && process.env.NODE_ENV !== 'production') {
    console.debug('[Route Perf]', '✓', finalPathname, `${duration.toFixed(0)}ms`);
  }

  enqueue({
    type: 'route_load',
    pathname: finalPathname,
    duration,
    exceeded: isRouteExceeded(duration),
    timestamp: Date.now(),
  });

  routeStartTime = null;
  currentPathname = null;
}

// ── API 请求时长追踪 ──

/** 进行中的 API 请求 Map：url -> startTime */
const inflightApi = new Map<string, number>();

/**
 * API 请求开始时调用
 *
 * @param url 请求 URL
 * @param method HTTP 方法
 */
export function startApiTiming(url: string, method: string = 'GET'): void {
  if (typeof window === 'undefined') return;
  const key = `${method.toUpperCase()}:${url}`;
  inflightApi.set(key, performance.now());
}

/**
 * API 请求结束时调用
 *
 * @param url 请求 URL
 * @param method HTTP 方法
 * @param status HTTP 状态码
 */
export function endApiTiming(url: string, method: string = 'GET', status: number = 200): void {
  if (typeof window === 'undefined') return;
  const key = `${method.toUpperCase()}:${url}`;
  const startTime = inflightApi.get(key);
  if (startTime === undefined) return;

  const duration = performance.now() - startTime;
  inflightApi.delete(key);

  // 阈值超限告警：超过阈值时 console.warn（所有环境），否则仅开发环境 console.debug
  if (isApiExceeded(duration)) {
    console.warn(
      `[API Perf] ⚠️ 慢接口 ${method.toUpperCase()} ${url} ${duration.toFixed(0)}ms`,
      `(阈值 ${PERF_THRESHOLDS.API_RESPONSE}ms)`,
    );
  } else if (typeof process !== 'undefined' && process.env.NODE_ENV !== 'production') {
    console.debug('[API Perf]', '✓', method.toUpperCase(), url, `${duration.toFixed(0)}ms`);
  }

  enqueue({
    type: 'api_timing',
    url,
    method: method.toUpperCase(),
    duration,
    status,
    exceeded: isApiExceeded(duration),
    timestamp: Date.now(),
  });
}

/**
 * 创建 API timing 包装器（高阶函数）
 *
 * 使用方式：
 *   const timedGet = wrapApiTiming('GET', api.get);
 *   const data = await timedGet('/users');
 */
export function wrapApiTiming<TArgs extends unknown[], TResult>(
  method: string,
  fn: (url: string, ...args: TArgs) => Promise<TResult>,
): (url: string, ...args: TArgs) => Promise<TResult> {
  return async (url: string, ...args: TArgs): Promise<TResult> => {
    startApiTiming(url, method);
    try {
      const result = await fn(url, ...args);
      endApiTiming(url, method, 200);
      return result;
    } catch (error: unknown) {
      const status = (error as { response?: { status?: number } })?.response?.status ?? 500;
      endApiTiming(url, method, status);
      throw error;
    }
  };
}

/**
 * 页面卸载时 flush
 */
export function flushRoutePerformanceOnUnload(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushQueue();
    }
  });
  window.addEventListener('pagehide', flushQueue);
}

/**
 * 获取当前统计快照（用于调试）
 */
export function getRoutePerformanceSnapshot(): {
  queueSize: number;
  inflightApiCount: number;
  currentRoute: string | null;
} {
  return {
    queueSize: reportQueue.length,
    inflightApiCount: inflightApi.size,
    currentRoute: currentPathname,
  };
}
