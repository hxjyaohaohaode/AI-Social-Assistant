/**
 * 网络异常处理服务 — 外部调用降级中心
 *
 * 设计意图：
 *   1. handleTimeout：超时降级，返回缓存数据或默认值，避免请求无限等待
 *   2. handleNetworkError：网络异常降级，记录日志后返回 fallback
 *   3. handleServiceUnavailable：服务不可用降级（如 503），返回友好提示
 *   4. handleConcurrentConflict：并发冲突处理（乐观锁重试 3 次）
 *
 * 使用方式：
 *   const result = await this.networkFallback.handleTimeout(
 *     () => this.httpService.get(url).toPromise(),
 *     { fallback: cachedData, timeoutMs: 5000 },
 *   );
 *
 * 信息时效：截至 2026-07-19
 */
import { Injectable, Logger } from '@nestjs/common';

/** 降级选项 */
export interface FallbackOptions<T> {
  /** 降级返回的默认值 */
  fallback?: T;
  /** 超时时间（毫秒），默认 5000ms */
  timeoutMs?: number;
  /** 操作名（用于日志标识） */
  operationName?: string;
}

/** 并发冲突重试选项 */
export interface RetryOptions {
  /** 最大重试次数，默认 3 */
  maxRetries?: number;
  /** 初始退避时间（毫秒），默认 100ms */
  initialBackoffMs?: number;
  /** 操作名（用于日志标识） */
  operationName?: string;
}

/** 默认超时时间 */
const DEFAULT_TIMEOUT_MS = 5000;
/** 默认最大重试次数 */
const DEFAULT_MAX_RETRIES = 3;
/** 默认初始退避 */
const DEFAULT_INITIAL_BACKOFF_MS = 100;

@Injectable()
export class NetworkFallbackService {
  private readonly logger = new Logger(NetworkFallbackService.name);

  /**
   * 超时降级：包装 fetcher，超时后返回 fallback
   * @param fetcher 实际执行的异步操作
   * @param options 降级选项
   */
  async handleTimeout<T>(
    fetcher: () => Promise<T>,
    options: FallbackOptions<T> = {},
  ): Promise<T> {
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const opName = options.operationName ?? 'unknown';

    return new Promise<T>((resolve) => {
      const timer = setTimeout(() => {
        this.logger.warn(
          `操作超时降级 [op=${opName} timeout=${timeoutMs}ms]，返回 fallback`,
        );
        resolve(options.fallback as T);
      }, timeoutMs);

      fetcher()
        .then((result) => {
          clearTimeout(timer);
          resolve(result);
        })
        .catch((error) => {
          clearTimeout(timer);
          this.logger.warn(
            `操作异常降级 [op=${opName}]: ${(error as Error).message}，返回 fallback`,
          );
          resolve(options.fallback as T);
        });
    });
  }

  /**
   * 网络异常降级：捕获 ENETUNREACH/ECONNRESET 等，返回 fallback
   */
  async handleNetworkError<T>(
    fetcher: () => Promise<T>,
    fallback: T,
    operationName = 'unknown',
  ): Promise<T> {
    try {
      return await fetcher();
    } catch (error) {
      const err = error as { code?: string; message?: string };
      const isNetworkError =
        err.code === 'ENETUNREACH' ||
        err.code === 'ECONNRESET' ||
        err.code === 'ECONNREFUSED' ||
        err.code === 'EHOSTUNREACH' ||
        /network|ECONN/gi.test(err.message || '');

      if (isNetworkError) {
        this.logger.warn(
          `网络异常降级 [op=${operationName} code=${err.code}]: ${err.message}，返回 fallback`,
        );
        return fallback;
      }
      throw error;
    }
  }

  /**
   * 服务不可用降级：捕获 503/502 等，返回 fallback
   */
  async handleServiceUnavailable<T>(
    fetcher: () => Promise<T>,
    fallback: T,
    operationName = 'unknown',
  ): Promise<T> {
    try {
      return await fetcher();
    } catch (error) {
      const status = (error as { status?: number; statusCode?: number }).status
        ?? (error as { status?: number; statusCode?: number }).statusCode;
      if (status === 503 || status === 502 || status === 504) {
        this.logger.warn(
          `服务不可用降级 [op=${operationName} status=${status}]，返回 fallback`,
        );
        return fallback;
      }
      throw error;
    }
  }

  /**
   * 并发冲突处理：乐观锁重试 3 次（指数退避）
   * @param fetcher 实际操作（应在冲突时抛出 409 Conflict）
   * @param options 重试选项
   */
  async handleConcurrentConflict<T>(
    fetcher: () => Promise<T>,
    options: RetryOptions = {},
  ): Promise<T> {
    const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    const initialBackoff = options.initialBackoffMs ?? DEFAULT_INITIAL_BACKOFF_MS;
    const opName = options.operationName ?? 'unknown';

    let lastError: unknown;
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        return await fetcher();
      } catch (error) {
        lastError = error;
        const status = (error as { status?: number; statusCode?: number }).status
          ?? (error as { status?: number; statusCode?: number }).statusCode;
        const isConflict = status === 409 || /conflict|optimistic lock/gi.test(
          (error as Error).message || '',
        );

        if (!isConflict || attempt === maxRetries - 1) {
          throw error;
        }

        const backoffMs = initialBackoff * Math.pow(2, attempt);
        this.logger.warn(
          `并发冲突，重试 [op=${opName} attempt=${attempt + 1}/${maxRetries} backoff=${backoffMs}ms]`,
        );
        await this.sleep(backoffMs);
      }
    }
    throw lastError;
  }

  /** sleep 工具方法 */
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
