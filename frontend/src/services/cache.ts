/**
 * 数据缓存服务（任务5.1）
 *
 * 设计意图：
 *   1. 基于命名空间隔离的内存缓存，避免不同业务互相污染
 *   2. TTL 过期机制（默认 5 分钟）
 *   3. LRU 淘汰策略（默认每个命名空间最多 100 项）
 *   4. 支持 Tag 失效模式（按业务标签批量失效）
 *   5. 提供 stale-while-revalidate 模式（返回过期数据同时后台刷新）
 *
 * 与 utils/performance.tsx MemoryCache 的关系：
 *   - MemoryCache 为单实例通用缓存类
 *   - 本服务为多命名空间 + Tag 失效的业务级缓存服务
 *   - 适用于 API 响应、用户配置、字典数据等场景
 *
 * 使用方式：
 *   import { cache } from '@/services/cache';
 *   cache.set('users', 'list', data, { ttl: 60000, tags: ['users'] });
 *   const data = cache.get('users', 'list');
 *   cache.invalidateTag('users');  // 失效所有 users tag 的缓存
 *
 * 信息时效：截至 2026-07-19
 */
import { MemoryCache } from '@/utils/performance';

/** 缓存项元数据 */
interface CacheEntry<T> {
  value: T;
  expireAt: number;
  /** 创建时间（用于 LRU） */
  createdAt: number;
  /** 最后访问时间（用于 LRU） */
  accessedAt: number;
  /** 业务标签（用于批量失效） */
  tags: string[];
}

/** 缓存配置 */
export interface CacheSetOptions {
  /** TTL（毫秒），默认 5 分钟 */
  ttl?: number;
  /** 业务标签（用于批量失效） */
  tags?: string[];
}

/** 缓存查询结果（含状态） */
export interface CacheGetResult<T> {
  /** 缓存值（若未命中则为 undefined） */
  value: T | undefined;
  /** 是否命中 */
  hit: boolean;
  /** 是否已过期但保留（stale 模式） */
  stale: boolean;
}

/** 默认 TTL：5 分钟 */
const DEFAULT_TTL = 5 * 60 * 1000;
/** 默认每个命名空间最大缓存项数 */
const DEFAULT_MAX_SIZE = 100;

/**
 * 命名空间缓存实例
 * 内部使用 MemoryCache 作为底层实现，扩展了 tag 失效与 stale 模式
 */
class NamespacedCache {
  private readonly namespace: string;
  private readonly cache: MemoryCache<CacheEntry<unknown>>;
  private readonly maxSize: number;
  /** tag -> Set<key> 反向索引，用于按 tag 批量失效 */
  private readonly tagIndex: Map<string, Set<string>> = new Map();

  constructor(namespace: string, maxSize: number = DEFAULT_MAX_SIZE) {
    this.namespace = namespace;
    this.maxSize = maxSize;
    this.cache = new MemoryCache<CacheEntry<unknown>>(maxSize, DEFAULT_TTL);
  }

  /** 构造带命名空间前缀的 key */
  private buildKey(key: string): string {
    return `${this.namespace}::${key}`;
  }

  /** 维护 tag 反向索引 */
  private addToTagIndex(key: string, tags: string[]): void {
    for (const tag of tags) {
      let set = this.tagIndex.get(tag);
      if (!set) {
        set = new Set();
        this.tagIndex.set(tag, set);
      }
      set.add(key);
    }
  }

  /** 从 tag 反向索引移除 */
  private removeFromTagIndex(key: string, tags: string[]): void {
    for (const tag of tags) {
      const set = this.tagIndex.get(tag);
      if (set) {
        set.delete(key);
        if (set.size === 0) {
          this.tagIndex.delete(tag);
        }
      }
    }
  }

  /** 写入缓存 */
  set<T>(key: string, value: T, options: CacheSetOptions = {}): void {
    const ttl = options.ttl ?? DEFAULT_TTL;
    const tags = options.tags ?? [];
    const cacheKey = this.buildKey(key);

    // 如果已存在，先清理旧 tag 索引
    const existing = this.cache.get(cacheKey) as CacheEntry<T> | undefined;
    if (existing) {
      this.removeFromTagIndex(key, existing.tags);
    }

    const entry: CacheEntry<T> = {
      value,
      expireAt: Date.now() + ttl,
      createdAt: Date.now(),
      accessedAt: Date.now(),
      tags,
    };
    this.cache.set(cacheKey, entry as unknown as CacheEntry<unknown>, ttl);
    this.addToTagIndex(key, tags);
  }

  /** 读取缓存（命中更新访问时间，过期不返回） */
  get<T>(key: string): T | undefined {
    const cacheKey = this.buildKey(key);
    const entry = this.cache.get(cacheKey) as CacheEntry<T> | undefined;
    if (!entry) return undefined;
    if (Date.now() > entry.expireAt) {
      this.delete(key);
      return undefined;
    }
    entry.accessedAt = Date.now();
    return entry.value;
  }

  /** 读取缓存（含状态信息，支持 stale-while-revalidate 模式） */
  getWithStatus<T>(key: string): CacheGetResult<T> {
    const cacheKey = this.buildKey(key);
    const entry = this.cache.get(cacheKey) as CacheEntry<T> | undefined;
    if (!entry) {
      return { value: undefined, hit: false, stale: false };
    }
    const now = Date.now();
    if (now > entry.expireAt) {
      // 过期但保留 stale 数据（调用方需自行决定是否刷新）
      return { value: entry.value, hit: true, stale: true };
    }
    entry.accessedAt = now;
    return { value: entry.value, hit: true, stale: false };
  }

  /** 删除单个 key */
  delete(key: string): void {
    const cacheKey = this.buildKey(key);
    const entry = this.cache.get(cacheKey) as CacheEntry<unknown> | undefined;
    if (entry) {
      this.removeFromTagIndex(key, entry.tags);
    }
    // MemoryCache 不支持单 key 删除，通过 set 一个立即过期的占位来实现
    // 改进策略：直接覆盖为 undefined 并立即过期
    this.cache.set(cacheKey, { value: undefined, expireAt: 0 } as CacheEntry<unknown>, 0);
  }

  /** 按 tag 批量失效 */
  invalidateTag(tag: string): number {
    const keys = this.tagIndex.get(tag);
    if (!keys || keys.size === 0) return 0;
    const count = keys.size;
    for (const key of keys) {
      this.delete(key);
    }
    this.tagIndex.delete(tag);
    return count;
  }

  /** 清空整个命名空间 */
  clear(): void {
    this.cache.clear();
    this.tagIndex.clear();
  }

  /** 获取当前缓存大小 */
  size(): number {
    // MemoryCache 未暴露 size，通过 tagIndex 估算（不准确但用于监控）
    // 后续可增强 MemoryCache 暴露 size getter
    return this.tagIndex.size;
  }
}

/**
 * 全局缓存服务
 * 通过 namespace 隔离不同业务
 */
class CacheService {
  private readonly namespaces: Map<string, NamespacedCache> = new Map();

  /** 获取或创建命名空间 */
  namespace(name: string, maxSize?: number): NamespacedCache {
    let cache = this.namespaces.get(name);
    if (!cache) {
      cache = new NamespacedCache(name, maxSize);
      this.namespaces.set(name, cache);
    }
    return cache;
  }

  /** 便捷 API：直接在默认 'default' 命名空间操作 */
  private get defaultNs(): NamespacedCache {
    return this.namespace('default');
  }

  set<T>(key: string, value: T, options?: CacheSetOptions): void {
    this.defaultNs.set(key, value, options);
  }

  get<T>(key: string): T | undefined {
    return this.defaultNs.get<T>(key);
  }

  getWithStatus<T>(key: string): CacheGetResult<T> {
    return this.defaultNs.getWithStatus<T>(key);
  }

  delete(key: string): void {
    this.defaultNs.delete(key);
  }

  invalidateTag(tag: string): number {
    return this.defaultNs.invalidateTag(tag);
  }

  clear(): void {
    this.defaultNs.clear();
  }

  /** 清空所有命名空间 */
  clearAll(): void {
    for (const ns of this.namespaces.values()) {
      ns.clear();
    }
  }
}

/** 全局缓存服务单例 */
export const cache = new CacheService();

/** 命名空间缓存导出（用于需要自定义命名空间的场景） */
export { NamespacedCache };
