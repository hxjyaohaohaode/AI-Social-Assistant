/**
 * 数据兜底服务 — 数据查询降级中心
 *
 * 设计意图：
 *   1. getWithCache：带缓存的查询（缓存命中返回缓存，否则查询并缓存）
 *   2. getWithDefault：查询失败返回默认值，避免阻塞业务流程
 *   3. handleNull：资源不存在时尝试重新查询（如刚创建的数据立即可读）
 *
 * 使用方式：
 *   const user = await this.dataFallback.getWithCache(
 *     `user:${userId}`,
 *     () => this.userRepo.findOne({ where: { id: userId } }),
 *     60000, // 缓存 60s
 *   );
 *
 * 信息时效：截至 2026-07-19
 */
import { Injectable, Logger } from '@nestjs/common';

/** 缓存条目 */
interface CacheEntry<T> {
  value: T;
  expireAt: number;
}

/** 默认缓存时间（毫秒） */
const DEFAULT_CACHE_TTL_MS = 60_000;
/** 默认重试次数 */
const DEFAULT_RETRY_COUNT = 1;
/** 默认重试间隔（毫秒） */
const DEFAULT_RETRY_DELAY_MS = 100;

@Injectable()
export class DataFallbackService {
  private readonly logger = new Logger(DataFallbackService.name);
  /** 内存缓存（生产环境建议替换为 Redis） */
  private readonly cache: Map<string, CacheEntry<unknown>> = new Map();

  /**
   * 带缓存的查询
   * @param key 缓存键（如 `user:${userId}`）
   * @param fetcher 实际查询函数
   * @param ttlMs 缓存有效期（毫秒），默认 60s
   */
  async getWithCache<T>(
    key: string,
    fetcher: () => Promise<T>,
    ttlMs: number = DEFAULT_CACHE_TTL_MS,
  ): Promise<T> {
    // 1. 检查缓存
    const cached = this.cache.get(key) as CacheEntry<T> | undefined;
    if (cached && cached.expireAt > Date.now()) {
      return cached.value;
    }

    // 2. 缓存未命中或已过期，执行查询
    try {
      const value = await fetcher();
      this.cache.set(key, { value, expireAt: Date.now() + ttlMs });
      return value;
    } catch (error) {
      // 3. 查询失败时返回旧缓存（如果有）
      if (cached) {
        this.logger.warn(
          `查询失败，返回旧缓存 [key=${key}]: ${(error as Error).message}`,
        );
        return cached.value;
      }
      throw error;
    }
  }

  /**
   * 查询失败返回默认值
   * @param defaultValue 默认值
   * @param fetcher 实际查询函数
   * @param operationName 操作名（用于日志标识）
   */
  async getWithDefault<T>(
    defaultValue: T,
    fetcher: () => Promise<T>,
    operationName = 'unknown',
  ): Promise<T> {
    try {
      return await fetcher();
    } catch (error) {
      this.logger.warn(
        `查询失败，返回默认值 [op=${operationName}]: ${(error as Error).message}`,
      );
      return defaultValue;
    }
  }

  /**
   * 资源不存在时尝试重新查询（如刚创建的数据立即可读）
   * @param resource 资源标识（用于日志）
   * @param fetcher 实际查询函数（返回 null/undefined 表示资源不存在）
   * @param retryCount 重试次数，默认 1 次
   * @param retryDelayMs 重试间隔，默认 100ms
   */
  async handleNull<T>(
    resource: string,
    fetcher: () => Promise<T | null | undefined>,
    retryCount: number = DEFAULT_RETRY_COUNT,
    retryDelayMs: number = DEFAULT_RETRY_DELAY_MS,
  ): Promise<T | null> {
    let lastResult: T | null | undefined = null;

    for (let attempt = 0; attempt <= retryCount; attempt++) {
      try {
        lastResult = await fetcher();
        if (lastResult) {
          return lastResult;
        }
        if (attempt < retryCount) {
          this.logger.warn(
            `资源不存在，重试 [resource=${resource} attempt=${attempt + 1}/${retryCount + 1}]`,
          );
          await this.sleep(retryDelayMs);
        }
      } catch (error) {
        this.logger.warn(
          `查询资源失败 [resource=${resource} attempt=${attempt + 1}]: ${(error as Error).message}`,
        );
        if (attempt >= retryCount) {
          return null;
        }
        await this.sleep(retryDelayMs);
      }
    }

    this.logger.warn(`资源不存在（已用尽重试） [resource=${resource}]`);
    return null;
  }

  /** 清除指定缓存 */
  invalidateCache(key: string): void {
    this.cache.delete(key);
  }

  /** 清除所有缓存 */
  clearAllCache(): void {
    this.cache.clear();
  }

  /** sleep 工具方法 */
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
