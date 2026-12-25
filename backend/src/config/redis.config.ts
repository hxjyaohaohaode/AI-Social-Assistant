import { ConfigService } from '@nestjs/config';
import type { RedisOptions } from 'ioredis';

/**
 * Redis 共享配置
 *
 * 设计意图：
 *   全局 Redis 客户端从 REDIS_URL 单一变量读取连接字符串，统一开发/生产配置。
 *   缺失 REDIS_URL 时 fail-closed 启动失败，避免运行时静默降级。
 *
 * 信息时效：截至 2026-07-30
 * 依据：ioredis 5.x（https://github.com/redis/ioredis）支持 `url` 选项解析
 *   `redis://[:password@]host[:port][/db]` 与 `rediss://`（TLS）格式。
 *
 * 强约束：
 *   1. REDIS_URL 必填，缺失或为空即抛错
 *   2. 不允许回退到默认 localhost（生产环境显式配置，避免开发值污染生产）
 *   3. 解析失败（非法 URL）即抛错
 */

/**
 * 解析 REDIS_URL 为 ioredis 连接选项
 *
 * ioredis 接受 url 形式：
 *   - redis://[username:password@]host[:port][/db]
 *   - rediss://... (TLS)
 *   - redis://localhost:6379/0
 *
 * @param configService NestJS ConfigService（运行时）或 undefined（CLI/Bootstrap 直接读 process.env）
 * @returns ioredis RedisOptions 对象
 */
export function buildRedisOptions(configService?: ConfigService): RedisOptions {
  const url = configService?.get<string>('REDIS_URL') ?? process.env.REDIS_URL;
  if (!url || url.trim().length === 0) {
    throw new Error(
      'REDIS_URL is required (Redis connection string, e.g. redis://:password@host:6379/0). ' +
        'Application refuses to start without a valid Redis connection (fail-closed).',
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    throw new Error('REDIS_URL must be a valid redis:// or rediss:// URL');
  }
  if (!['redis:', 'rediss:'].includes(parsed.protocol)) {
    throw new Error('REDIS_URL protocol must be redis:// or rediss://');
  }
  if (!parsed.hostname) {
    throw new Error('REDIS_URL must include a hostname');
  }

  const dbPath = parsed.pathname.replace(/^\//, '');
  if (dbPath && !/^\d+$/.test(dbPath)) {
    throw new Error('REDIS_URL database path must be a non-negative integer');
  }

  // ioredis only accepts a URL as the constructor's first string argument; it does
  // not consume an arbitrary `{ url }` RedisOptions field. Parse explicitly so the
  // same options object can also be reused by BullMQ and the distributed lock client.
  return {
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : 6379,
    username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
    password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
    db: dbPath ? Number(dbPath) : 0,
    tls: parsed.protocol === 'rediss:' ? {} : undefined,
    // 失败时重试策略：最多 3 次，避免无限刷屏
    retryStrategy: (times: number): number | null => {
      if (times > 3) return null;
      return Math.min(times * 500, 2000);
    },
    // 健康检查：连接后执行 PING，确认 Redis 可达
    enableReadyCheck: true,
    // 请求级重试：BullMQ 等场景需要 null 才不会阻塞队列
    maxRetriesPerRequest: null,
  };
}
