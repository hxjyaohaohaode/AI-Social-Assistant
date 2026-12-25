import { Global, Module, Logger } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { DistributedLockService } from './distributed-lock.service';
import { REDIS_CLIENT } from './lock.constants';
import { buildRedisOptions } from '../../config/redis.config';

/**
 * 分布式锁模块
 *
 * 设计意图：
 * 1. 创建独立的 Redis 连接供锁服务使用，不与 BullMQ 共享连接池避免相互阻塞
 * 2. 设为 @Global() 全局模块，锁作为基础设施服务无需在各业务模块重复 import
 * 3. 复用全局 REDIS_URL 单一事实源，避免队列/锁/业务客户端连接到不同实例
 *
 * 注意：REDIS_CLIENT token 已抽取到 lock.constants.ts，
 * 避免 distributed-lock.service.ts 反向导入本模块形成循环依赖。
 */
@Global()
@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService): Redis => {
        const redis = new Redis({
          ...buildRedisOptions(config),
          // 锁操作不应重试阻塞，获取失败立即返回
          maxRetriesPerRequest: null,
          enableReadyCheck: false,
          // 开发环境容错：Redis 不可用时降级为惰性连接，不阻塞应用启动
          lazyConnect: true,
          retryStrategy: (times: number) => {
            // 最多重试 3 次，之后停止重试避免无限刷屏
            if (times > 3) return null;
            return Math.min(times * 500, 2000);
          },
        });
        // 捕获连接错误，避免未处理的 error 事件导致进程崩溃
        // P1 修复：移除 NODE_ENV 判断——Redis 连接失败在任何环境都必须以 error 级别落日志。
        //   原实现生产环境静默吞掉该错误，运维无法感知分布式锁已失效（withLockStrict 会持续抛错却查不到根因）。
        const logger = new Logger(LockModule.name);
        redis.on('error', (err: Error) => {
          logger.error(`[LockModule] Redis 连接失败，分布式锁功能将不可用: ${err.message}`);
        });
        return redis;
      },
    },
    DistributedLockService,
  ],
  exports: [DistributedLockService, REDIS_CLIENT],
})
export class LockModule { }
