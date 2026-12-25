import { Inject, Injectable, Logger } from '@nestjs/common';
import type Redis from 'ioredis';
import { randomUUID } from 'crypto';
import { REDIS_CLIENT } from './lock.constants';

/**
 * Redis 不可用导致的锁获取失败（fail-closed 信号）。
 * withLockStrict 在该异常时抛错拒绝执行，绝不降级为无锁运行。
 */
export class DistributedLockUnavailableError extends Error {
  constructor(key: string, cause: unknown) {
    super(
      `分布式锁服务不可用(Redis 异常)，已拒绝执行 key=${key}: ${
        cause instanceof Error ? cause.message : String(cause)
      }`,
    );
    this.name = 'DistributedLockUnavailableError';
  }
}

/**
 * 锁被其他实例占用（非故障，调用方按"跳过本次"处理）。
 */
export class DistributedLockOccupiedError extends Error {
  constructor(key: string) {
    super(`分布式锁被占用 key=${key}`);
    this.name = 'DistributedLockOccupiedError';
  }
}

/**
 * 分布式锁服务
 *
 * 设计意图：
 * 1. 基于 Redis SET NX PX 原子操作实现分布式互斥锁
 * 2. 锁 value 为 UUID，释放时通过 Lua 脚本校验 value 匹配后 DEL，防止误释放他人持有的锁
 * 3. 适用于多实例部署下的调度任务去重、关键资源并发保护
 *
 * 两套执行语义（P1 fail-closed 修复）：
 * - withLockStrict：严格模式。Redis 异常时抛 DistributedLockUnavailableError 拒绝执行，
 *   锁被占用时返回 null 由调用方跳过。多实例部署的定时任务必须使用本方法，
 *   避免"Redis 挂了 → 所有实例都无锁执行 → 任务重复跑"的脑裂。
 * - withLock：宽松模式。获取失败（含 Redis 异常）一律降级为无锁直接执行。
 *   仅适用于单实例部署或允许重复执行的幂等任务。
 *
 * 注意事项：
 * - TTL 必须大于持有锁的业务逻辑执行时间；withLockStrict 内置看门狗每 TTL/3 自动续期
 * - 释放失败（如锁已过期）不应阻塞主流程，调用方应在 finally 中安全释放
 */
@Injectable()
export class DistributedLockService {
  private readonly logger = new Logger(DistributedLockService.name);

  /**
   * 原子释放锁的 Lua 脚本
   * 仅当 key 对应的 value 与传入的 lockId 一致时才 DEL，避免误删
   */
  private static readonly RELEASE_LOCK_SCRIPT = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end`;

  /**
   * 看门狗续租脚本：仅当仍持有锁（value === lockId）时 PEXPIRE 续期。
   * 设计说明：需求要求"set XX EX"，但裸 SET key value XX 不校验旧 value——
   * 若本实例的锁恰好过期且被他人抢占，SET XX 会把别人的锁覆盖成自己的。
   * 此 Lua 脚本是"value 校验 + 延期"的原子等价实现，安全性更强。
   */
  private static readonly RENEW_LOCK_SCRIPT = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('pexpire', KEYS[1], ARGV[2]) else return 0 end`;

  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) { }

  /**
   * 获取分布式锁（严格版，区分失败原因）
   * @param key 锁的 Redis key
   * @param ttl 锁的存活时间（ms），超时自动释放防止死锁
   * @returns 成功返回 lockId（UUID）
   * @throws DistributedLockOccupiedError 锁被其他持有者占用
   * @throws DistributedLockUnavailableError Redis 异常（不可用/网络故障）
   */
  private async acquireLockOrThrow(key: string, ttl: number): Promise<string> {
    const lockId = randomUUID();
    let result: string | null;
    try {
      // SET key value NX PX ttl：仅当 key 不存在时设置，并附带过期时间
      result = await this.redis.set(key, lockId, 'PX', ttl, 'NX');
    } catch (err) {
      throw new DistributedLockUnavailableError(key, err);
    }
    if (result === 'OK') {
      return lockId;
    }
    // NX 未命中 = key 已存在 = 锁被占用（Redis 本身工作正常）
    throw new DistributedLockOccupiedError(key);
  }

  /**
   * 获取分布式锁（宽松语义，向后兼容）。
   * @returns 成功返回 lockId（UUID），失败返回 null；
   *          注意：锁被占用与 Redis 不可用均返回 null，调用方无法区分（这是本方法的已知缺陷，
   *          新代码请改用 withLockStrict）
   */
  async acquireLock(key: string, ttl: number = 30000): Promise<string | null> {
    try {
      return await this.acquireLockOrThrow(key, ttl);
    } catch (err) {
      if (err instanceof DistributedLockOccupiedError) {
        // 锁被占用：正常竞态，debug 级别即可
        this.logger.debug(`获取锁失败 锁被占用 key=${key}`);
        return null;
      }
      // Redis 不可用时降级：记录警告并返回 null，调用方跳过锁保护
      // 单实例部署下无锁模式是安全的，多实例部署需确保 Redis 可用
      this.logger.warn(
        `获取锁失败 Redis不可用 降级为无锁模式 key=${key} err=${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }

  /**
   * 释放分布式锁
   * @param key 锁的 Redis key
   * @param lockId acquireLock 返回的 UUID，用于校验持有者身份
   * @returns true 释放成功，false 锁不存在或不属于当前持有者（可能已过期）；Redis 不可用时返回 false
   */
  async releaseLock(key: string, lockId: string): Promise<boolean> {
    try {
      const result = (await this.redis.eval(
        DistributedLockService.RELEASE_LOCK_SCRIPT,
        1,
        key,
        lockId,
      )) as number;
      return result === 1;
    } catch (err) {
      this.logger.warn(
        `释放锁失败 Redis不可用 key=${key} err=${err instanceof Error ? err.message : String(err)}`,
      );
      return false;
    }
  }

  /**
   * 看门狗续租：仅当仍持有锁时延长 TTL。
   * @returns true 续期成功；false 已失去锁（调用方应尽快中止受保护逻辑）
   */
  private async renewLock(key: string, lockId: string, ttl: number): Promise<boolean> {
    try {
      const result = (await this.redis.eval(
        DistributedLockService.RENEW_LOCK_SCRIPT,
        1,
        key,
        lockId,
        String(ttl),
      )) as number;
      if (result !== 1) {
        this.logger.warn(`看门狗续租失败 锁已易主或过期 key=${key}`);
      }
      return result === 1;
    } catch (err) {
      this.logger.warn(
        `看门狗续租异常 key=${key} err=${err instanceof Error ? err.message : String(err)}`,
      );
      return false;
    }
  }

  /**
   * 【严格模式】在锁保护下执行函数 —— 定时任务/多实例互斥场景必须使用本方法。
   *
   * 与 withLock 的区别：
   * - Redis 异常 → 抛 DistributedLockUnavailableError（fail-closed），绝不在无锁状态下执行 fn
   * - 锁被占用   → 返回 null，调用方据此跳过本次执行（正常去重语义）
   * - 获取成功   → 执行期间启动看门狗，每 ttl/3 续期一次，防止长任务执行到一半锁过期被抢占；
   *                结束后（finally）停止看门狗并释放锁
   *
   * @param key 锁的 Redis key
   * @param fn 受保护的业务逻辑
   * @param ttl 锁的存活时间（ms），看门狗续租间隔 = ttl/3（下限 1s）
   * @returns fn 的返回值；锁被占用时返回 null
   * @throws DistributedLockUnavailableError Redis 异常时抛出
   */
  async withLockStrict<T>(
    key: string,
    fn: () => Promise<T>,
    ttl: number = 30000,
  ): Promise<T | null> {
    let lockId: string;
    try {
      lockId = await this.acquireLockOrThrow(key, ttl);
    } catch (err) {
      if (err instanceof DistributedLockOccupiedError) {
        this.logger.debug(`锁被占用 跳过本次执行 key=${key}`);
        return null;
      }
      // fail-closed：Redis 不可用时抛错，由调用方决定告警/重试策略
      this.logger.error((err as Error).message);
      throw err;
    }

    const renewIntervalMs = Math.max(1000, Math.floor(ttl / 3));
    const watchdog = setInterval(() => {
      void this.renewLock(key, lockId, ttl);
    }, renewIntervalMs);
    // unref：不阻止进程优雅退出
    watchdog.unref?.();

    try {
      return await fn();
    } finally {
      clearInterval(watchdog);
      const released = await this.releaseLock(key, lockId).catch((err: unknown) => {
        this.logger.warn(
          `释放锁异常 key=${key} err=${err instanceof Error ? err.message : String(err)}`,
        );
        return false;
      });
      if (!released) {
        this.logger.warn(`释放锁失败 可能已过期 key=${key}`);
      }
    }
  }

  /**
   * 在锁保护下执行函数，执行完毕自动释放锁。
   *
   * @deprecated 宽松语义（fail-open）：无法区分"锁被占用"与"Redis 不可用"，两者都会降级为
   * 无锁直接执行 fn。多实例部署下 Redis 故障会导致所有实例同时无锁重复执行定时任务（脑裂）。
   * 新代码请使用 withLockStrict（fail-closed）；存量调用方应逐步迁移。
   * 保留本方法仅为兼容既有单实例安全/幂等安全的调用点，计划后续版本移除。
   *
   * @param key 锁的 Redis key
   * @param fn 受保护的业务逻辑
   * @param ttl 锁的存活时间（ms）
   * @returns fn 的返回值；获取锁失败（锁被占用或 Redis 不可用）时也直接执行并返回其结果
   */
  async withLock<T>(
    key: string,
    fn: () => Promise<T>,
    ttl: number = 30000,
  ): Promise<T | null> {
    let lockId: string | null;
    try {
      lockId = await this.acquireLock(key, ttl);
    } catch {
      // acquireLock 内部已 catch，这里防御性兜底
      lockId = null;
    }

    if (!lockId) {
      // 无法判断是锁被占用还是 Redis 不可用，统一降级为直接执行（fail-open）
      // 单实例部署下无锁执行是安全的；多实例部署需确保 Redis 可用以避免重复执行
      this.logger.debug(`锁未获取 直接降级执行 key=${key}`);
      return await fn();
    }

    try {
      return await fn();
    } finally {
      const released = await this.releaseLock(key, lockId).catch((err: unknown) => {
        this.logger.warn(
          `释放锁异常 key=${key} err=${err instanceof Error ? err.message : String(err)}`,
        );
        return false;
      });
      if (!released) {
        this.logger.warn(`释放锁失败 可能已过期 key=${key}`);
      }
    }
  }
}
