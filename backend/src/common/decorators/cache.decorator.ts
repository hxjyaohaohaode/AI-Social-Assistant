/**
 * 缓存装饰器
 *
 * 设计意图：
 *   - @Cacheable: 标记方法返回值应被缓存，命中缓存时直接返回，未命中时执行方法并写入缓存
 *   - @CacheEvict: 标记方法执行后应清除指定模式的缓存
 *   - 装饰器仅写入元数据，实际缓存读写由 CacheInterceptor 完成
 *
 * SpEL 表达式支持：
 *   - 支持 '{argName}' 占位符，运行时从方法参数中提取值拼接成缓存 key
 *   - 示例：@Cacheable('user:{userId}', 300) 会从参数中查找名为 userId 的参数
 *   - 未提供参数名时使用 '{0}', '{1}' 等位置索引
 *
 * 信息时效：截至 2026-07-20
 */
import { SetMetadata } from '@nestjs/common';

/** 元数据 key：缓存写入配置 */
export const CACHEABLE_KEY = 'cache:cacheable';
/** 元数据 key：缓存清除配置 */
export const CACHE_EVICT_KEY = 'cache:evict';

export interface CacheableOptions {
  /** 缓存 key 模板，支持 '{argName}' 占位符 */
  key: string;
  /** TTL（毫秒），默认 5 分钟 */
  ttl?: number;
  /**
   * 是否按登录用户隔离缓存（2026-08-23 P2 安全机制）。
   * true 时 CacheInterceptor 自动在缓存 key 后追加 `:actor:{user.id}`，
   * 防止 A 用户命中 B 用户的缓存造成越权数据泄露。
   * 未登录请求统一落到 ':actor:anonymous' 桶。
   */
  actorScope?: boolean;
}

export interface CacheEvictOptions {
  /** 要清除的 key 模式（支持 '*' 通配符），支持 '{argName}' 占位符 */
  key: string;
  /** 是否在方法执行前清除（默认 false，方法执行后清除） */
  beforeInvocation?: boolean;
}

/**
 * 缓存写入装饰器。
 *
 * 用法：
 *   @Cacheable('user:{userId}', 300_000)
 *   async findById(@Param('userId') userId: string) { ... }
 *
 * 按用户隔离缓存（防止跨用户命中他人数据）：
 *   @Cacheable('dashboard:overview', 60_000, { actorScope: true })
 *
 * @param key 缓存 key 模板，支持 '{argName}' 占位符
 * @param ttl TTL（毫秒），默认 5 分钟
 * @param options 额外选项：actorScope=true 时缓存 key 追加请求用户 ID
 */
export const Cacheable = (key: string, ttl?: number, options?: { actorScope?: boolean }) =>
  SetMetadata(CACHEABLE_KEY, { key, ttl, ...(options ?? {}) } satisfies CacheableOptions);

/**
 * 缓存清除装饰器。
 *
 * 用法：
 *   @CacheEvict('user:{userId}')
 *   async update(@Param('userId') userId: string) { ... }
 *
 *   @CacheEvict('user:*')  // 清除所有 user: 开头的缓存
 *   async clearAll() { ... }
 *
 * @param key 缓存 key 模板，支持 '*' 通配符与 '{argName}' 占位符
 * @param beforeInvocation 是否在方法执行前清除（默认 false）
 */
export const CacheEvict = (key: string, beforeInvocation = false) =>
  SetMetadata(CACHE_EVICT_KEY, { key, beforeInvocation } satisfies CacheEvictOptions);
