import { Global, Module, Logger } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { buildRedisOptions } from '../../config/redis.config';

/**
 * Redis 客户端注入 token
 *
 * 设计意图：
 *   独立常量，避免模块与服务之间形成循环依赖（参考 lock.constants.ts 模式）。
 *
 * 命名约定：
 *   使用 REDIS_DEFAULT_CLIENT 而非 REDIS_CLIENT（已被 common/lock 模块占用），
 *   两者职责区分：
 *     - REDIS_CLIENT（lock 模块）：分布式锁专用，host/port/password 配置
 *     - REDIS_DEFAULT_CLIENT（本模块）：业务通用，REDIS_URL 配置
 *   后续 P0-07（webhook 防重放）/ P0-08（OAuth state 一次性 nonce）/
 *   P1-07（refresh token 黑名单）应注入 REDIS_DEFAULT_CLIENT。
 */
export const REDIS_DEFAULT_CLIENT = 'REDIS_DEFAULT_CLIENT';

/** Redis PING 验证超时（毫秒） */
const REDIS_PING_TIMEOUT_MS = 5000;

/**
 * 全局 Redis 模块
 *
 * 设计意图：
 *   1. 提供业务通用的 ioredis 客户端，从 REDIS_URL 读取连接（fail-closed）
 *   2. 启动时执行 PING 验证连接可达，失败时阻止应用启动（fail-closed）
 *   3. 设为 @Global()，业务模块直接 @Inject(REDIS_DEFAULT_CLIENT) 即可使用
 *
 * 与 LockModule 的关系：
 *   - LockModule 独立创建 Redis 连接（host/port/password 配置），用于分布式锁
 *   - 本模块提供通用 Redis 连接（url 配置），用于业务（refresh 黑名单等）
 *   - 两者不共享连接池，避免相互阻塞
 *
 * 信息时效：截至 2026-07-30
 */
@Global()
@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: REDIS_DEFAULT_CLIENT,
      inject: [ConfigService],
      useFactory: async (config: ConfigService): Promise<Redis> => {
        const options = buildRedisOptions(config);
        const redis = new Redis(options);
        const logger = new Logger('RedisModule');

        // 捕获连接错误，避免未处理的 error 事件导致进程崩溃
        redis.on('error', (err: Error) => {
          logger.error(`Redis 连接错误: ${err.message}`);
        });

        // fail-closed：启动时 PING 验证，超时或失败则抛错
        try {
          const pingPromise = redis.ping();
          const timeoutPromise = new Promise<never>((_, reject) => {
            setTimeout(() => reject(new Error('Redis PING timeout')), REDIS_PING_TIMEOUT_MS);
          });
          await Promise.race([pingPromise, timeoutPromise]);
          logger.log('Redis PING 成功，连接就绪');
        } catch (err) {
          // 关闭连接避免遗留 socket
          redis.disconnect();
          const msg = err instanceof Error ? err.message : String(err);
          throw new Error(
            `Redis 连接验证失败 (fail-closed): ${msg}。请检查 REDIS_URL 配置与 Redis 服务可用性。`,
          );
        }

        return redis;
      },
    },
  ],
  exports: [REDIS_DEFAULT_CLIENT],
})
export class RedisModule {}
