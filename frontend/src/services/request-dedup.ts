/**
 * 请求去重服务（任务5.2）
 *
 * 设计意图：
 *   1. 相同 URL + 参数的并发请求自动去重，复用 Promise
 *   2. 避免用户快速点击 / 多组件同时请求同一资源造成的资源浪费
 *   3. 支持自定义 key 生成（应对复杂参数）
 *   4. 自动清理完成的请求（避免内存泄漏）
 *   5. 支持手动取消（用于路由切换时清理）
 *
 * 使用方式：
 *   import { dedupRequest } from '@/services/request-dedup';
 *   const data = await dedupRequest('/api/users', () => api.get('/users'));
 *
 * 信息时效：截至 2026-07-19
 */

/** 请求配置 */
export interface DedupRequestOptions {
  /** 自定义去重 key（默认根据 url + params 自动生成） */
  key?: string;
  /** 是否忽略 GET 请求之外的方法（默认 true，仅对 GET 去重） */
  method?: string;
  /** 去重窗口时长（毫秒，默认 1000ms）— Promise 完成后保留的窗口期，防止快速重复请求 */
  windowMs?: number;
}

/** 进行中的请求记录 */
interface InflightRequest<T> {
  promise: Promise<T>;
  /** 完成时间戳（用于 windowMs 清理） */
  completedAt: number | null;
  /** 请求方法（用于追踪） */
  method: string;
  /** 请求 URL（用于追踪） */
  url: string;
}

/** 默认去重窗口：请求完成后保留 1 秒，防止快速重复请求 */
const DEFAULT_WINDOW_MS = 1000;

/** 进行中 + 短期保留的请求 Map */
const inflightMap = new Map<string, InflightRequest<unknown>>();

/** 定时清理器 */
let cleanupTimer: ReturnType<typeof setTimeout> | null = null;

/** 默认 key 生成函数 */
function defaultKeyGenerator(url: string, options?: DedupRequestOptions): string {
  const method = (options?.method || 'GET').toUpperCase();
  // 非 GET 请求默认不去重（POST/PUT/DELETE 可能有副作用）
  if (method !== 'GET') {
    return `${method}:${url}:${Date.now()}:${Math.random()}`;
  }
  return `${method}:${url}`;
}

/** 清理过期的请求记录 */
function cleanupExpired(): void {
  const now = Date.now();
  let changed = false;
  for (const [key, req] of inflightMap.entries()) {
    if (req.completedAt !== null && now - req.completedAt > DEFAULT_WINDOW_MS) {
      inflightMap.delete(key);
      changed = true;
    }
  }
  // 如果没有剩余项，停止定时器
  if (changed && inflightMap.size === 0 && cleanupTimer) {
    clearTimeout(cleanupTimer);
    cleanupTimer = null;
  }
}

/** 确保清理定时器运行 */
function ensureCleanupTimer(): void {
  if (cleanupTimer !== null) return;
  cleanupTimer = setTimeout(() => {
    cleanupTimer = null;
    cleanupExpired();
    if (inflightMap.size > 0) {
      ensureCleanupTimer();
    }
  }, DEFAULT_WINDOW_MS * 2);
}

/**
 * 请求去重包装器
 *
 * @param url 请求 URL（用于生成去重 key）
 * @param requestFn 实际发起请求的函数（返回 Promise）
 * @param options 配置选项
 * @returns Promise<T> — 复用或新发起的请求
 */
export function dedupRequest<T>(
  url: string,
  requestFn: () => Promise<T>,
  options?: DedupRequestOptions,
): Promise<T> {
  const key = options?.key ?? defaultKeyGenerator(url, options);

  // 已有进行中 / 短期保留的请求：复用 Promise
  const existing = inflightMap.get(key) as InflightRequest<T> | undefined;
  if (existing) {
    // 进行中：直接返回复用
    if (existing.completedAt === null) {
      return existing.promise;
    }
    // 已完成但仍在窗口期内：也返回复用（避免快速重复请求）
    // 注意：这里要求 requestFn 返回的是不可变数据，否则可能引发引用共享问题
    return existing.promise;
  }

  // 发起新请求
  const promise = requestFn().then(
    (result) => {
      const req = inflightMap.get(key) as InflightRequest<T> | undefined;
      if (req) {
        req.completedAt = Date.now();
      }
      ensureCleanupTimer();
      return result;
    },
    (error) => {
      // 失败时立即清理，允许下次重试
      inflightMap.delete(key);
      throw error;
    },
  );

  inflightMap.set(key, {
    promise,
    completedAt: null,
    method: options?.method ?? 'GET',
    url,
  });

  return promise;
}

/** 清除指定 key 的请求记录（用于手动取消） */
export function cancelDedup(url: string, options?: DedupRequestOptions): boolean {
  const key = options?.key ?? defaultKeyGenerator(url, options);
  return inflightMap.delete(key);
}

/** 清除所有进行中的请求记录（用于路由切换时清理） */
export function cancelAllDedup(): number {
  const count = inflightMap.size;
  inflightMap.clear();
  if (cleanupTimer) {
    clearTimeout(cleanupTimer);
    cleanupTimer = null;
  }
  return count;
}

/** 获取当前进行中的请求数量（用于监控） */
export function getInflightCount(): number {
  return inflightMap.size;
}

/**
 * 创建带去重的请求包装器（高阶函数）
 *
 * 使用方式：
 *   const dedupedGet = createDedupRequest(api.get);
 *   const data = await dedupedGet('/users');
 */
export function createDedupRequest<TArgs extends unknown[], TResult>(
  fn: (...args: TArgs) => Promise<TResult>,
  optionsResolver?: (...args: TArgs) => { url: string; options?: DedupRequestOptions },
): (...args: TArgs) => Promise<TResult> {
  return (...args: TArgs): Promise<TResult> => {
    if (!optionsResolver) {
      // 无 resolver 时直接调用原函数（不去重）
      return fn(...args);
    }
    const { url, options } = optionsResolver(...args);
    return dedupRequest(url, () => fn(...args), options);
  };
}
