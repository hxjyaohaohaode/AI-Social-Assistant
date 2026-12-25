/**
 * 通用内存缓存服务（开发环境优先方案）
 *
 * 设计意图：
 *   - 提供基于 Map 的轻量级 TTL 缓存，无需依赖 Redis 即可使用
 *   - 支持命名空间隔离，便于按业务模块清理（如 'user:*'、'config:*'）
 *   - 通过 async lock 实现同 key 的并发安全，避免缓存击穿
 *   - 生产环境可替换为 Redis 实现而不破坏调用方
 *
 * 局限性：
 *   - 不支持多进程共享（多实例部署时各进程缓存独立）
 *   - 不持久化，进程重启后缓存丢失
 *   - 适合中小规模热点数据，不适合大数据集
 *
 * 信息时效：截至 2026-07-20
 */
import { Injectable, Logger } from '@nestjs/common';

/** 缓存条目内部结构 */
interface CacheEntry<T> {
  value: T;
  expireAt: number; // 毫秒时间戳，0 表示永不过期
}

/** 默认 TTL：5 分钟 */
const DEFAULT_TTL_MS = 5 * 60 * 1000;
/** 默认清理间隔：60 秒 */
const DEFAULT_CLEANUP_INTERVAL_MS = 60 * 1000;

@Injectable()
export class CacheService {
  private readonly logger = new Logger(CacheService.name);
  /** 主存储：key -> CacheEntry */
  private readonly store = new Map<string, CacheEntry<unknown>>();
  /** 同 key 异步锁：key -> Promise 链 */
  private readonly locks = new Map<string, Promise<unknown>>();
  /** 定时清理器引用 */
  private readonly cleanupTimer: NodeJS.Timeout;

  constructor() {
    // 定时清理过期条目，避免内存泄漏
    this.cleanupTimer = setInterval(() => this.runCleanup(), DEFAULT_CLEANUP_INTERVAL_MS);
    // 不阻止进程退出
    this.cleanupTimer.unref();
  }

  /**
   * 读取缓存值。已过期或不存在返回 null。
   */
  get<T>(key: string): T | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expireAt !== 0 && entry.expireAt < Date.now()) {
      this.store.delete(key);
      return null;
    }
    return entry.value as T;
  }

  /**
   * 写入缓存值。
   * @param ttl 过期时间（毫秒），0 表示永不过期
   */
  set<T>(key: string, value: T, ttl: number = DEFAULT_TTL_MS): void {
    const expireAt = ttl > 0 ? Date.now() + ttl : 0;
    this.store.set(key, { value, expireAt });
  }

  /**
   * 删除指定 key。
   */
  del(key: string): void {
    this.store.delete(key);
  }

  /**
   * 按模式批量删除缓存。
   * 支持通配符 '*'，如 'user:*' 删除所有以 'user:' 开头的 key。
   */
  clear(pattern: string): number {
    if (!pattern.includes('*')) {
      const had = this.store.has(pattern);
      this.store.delete(pattern);
      return had ? 1 : 0;
    }
    const regex = this.patternToRegExp(pattern);
    let deleted = 0;
    for (const key of this.store.keys()) {
      if (regex.test(key)) {
        this.store.delete(key);
        deleted++;
      }
    }
    return deleted;
  }

  /**
   * 清空全部缓存（慎用）。
   */
  clearAll(): void {
    this.store.clear();
    this.locks.clear();
  }

  /**
   * 通过加载函数获取缓存值（缓存击穿防护）。
   *
   * 设计意图：同 key 并发请求时，仅第一个请求触发 loader，其余请求等待结果，
   *           避免缓存击穿导致数据库瞬时压力过大。
   *
   * @param key 缓存键
   * @param ttl 过期时间（毫秒）
   * @param loader 缓存未命中时的加载函数
   */
  async getOrLoad<T>(key: string, ttl: number, loader: () => Promise<T>): Promise<T> {
    const cached = this.get<T>(key);
    if (cached !== null) return cached;

    // 同 key 串行化：复用进行中的加载 Promise
    const existing = this.locks.get(key);
    if (existing) {
      return existing as Promise<T>;
    }

    const loadPromise = (async () => {
      try {
        const value = await loader();
        this.set(key, value, ttl);
        return value;
      } finally {
        this.locks.delete(key);
      }
    })();

    this.locks.set(key, loadPromise);
    return loadPromise;
  }

  /**
   * 定时清理任务：移除所有过期条目。
   */
  private runCleanup(): void {
    const now = Date.now();
    let cleaned = 0;
    for (const [key, entry] of this.store) {
      if (entry.expireAt !== 0 && entry.expireAt < now) {
        this.store.delete(key);
        cleaned++;
      }
    }
    if (cleaned > 0) {
      this.logger.debug?.(`缓存清理: 移除 ${cleaned} 个过期条目`);
    }
  }

  /**
   * 将通配符模式转换为正则表达式。
   * '*' 匹配任意字符（含空），其余字符按字面量匹配。
   */
  private patternToRegExp(pattern: string): RegExp {
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    return new RegExp(`^${escaped}$`);
  }
}
