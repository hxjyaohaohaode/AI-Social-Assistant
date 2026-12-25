/**
 * AiProviderKeyStateStore — Key 冷却与幂等标记的 Redis 存取（Task 3.3）
 *
 * 设计意图：
 *   1. 从 AiProviderFallbackService 拆出 Redis 交互（单一职责，控制服务文件行数）；
 *   2. 冷却标记：值=失败类别，TTL=类别冷却时长（auth_failed 长 / rate_limited 短），
 *      多实例共享，对 ApiKeyEntity 零侵入（无需数据库迁移）；
 *   3. 幂等标记：生成类请求 SETNX 短窗口，防 Key 轮换重试与重复提交造成重复计费。
 *
 * 降级取舍（诚实声明）：Redis 异常时 fail-open（warn 日志放行）——主链路可用性
 * 优先；Redis 层自身的兜底归 Task 3.2 的 REDIS 层策略。
 *
 * 信息时效：截至 2026-08-14
 */
import { Injectable, Logger, Optional, Inject } from '@nestjs/common';
import type Redis from 'ioredis';
import { REDIS_DEFAULT_CLIENT } from '../../../common/redis/redis.module';
import {
  AiKeyFailureCategory,
  AiProviderCallError,
  CATEGORY_COOLDOWN_SECONDS,
  COOLDOWN_CATEGORIES,
  IDEMPOTENCY_PREFIX,
  KEY_COOLDOWN_PREFIX,
} from './ai-provider-fallback.types';

/** 生成类幂等窗口（秒）：覆盖 Key 轮换重试 + 客户端重复提交的短窗口 */
export const IDEMPOTENCY_WINDOW_SECONDS = 120;

/** 幂等获取结果 */
export type IdempotencyResult = 'acquired' | 'duplicate' | 'unavailable';

@Injectable()
export class AiProviderKeyStateStore {
  private readonly logger = new Logger(AiProviderKeyStateStore.name);

  constructor(
    @Optional() @Inject(REDIS_DEFAULT_CLIENT) private readonly redis?: Redis,
  ) {}

  /** Key 是否在冷却期（Redis 异常 fail-open 视为未冷却） */
  async isCoolingDown(keyId: string): Promise<boolean> {
    if (!this.redis) return false;
    try {
      return (await this.redis.get(`${KEY_COOLDOWN_PREFIX}${keyId}`)) !== null;
    } catch (err) {
      this.logger.warn(
        `Key 冷却状态查询失败（fail-open 视为未冷却）keyId=${keyId}: ${(err as Error).message}`,
      );
      return false;
    }
  }

  /** auth_failed/rate_limited 失败 → 写入冷却标记（值=类别，TTL=类别冷却时长） */
  async markCooldownIfEligible(keyId: string, err: unknown): Promise<void> {
    if (!(err instanceof AiProviderCallError)) return;
    if (!COOLDOWN_CATEGORIES.includes(err.category)) return;
    if (!this.redis) return;
    const seconds = CATEGORY_COOLDOWN_SECONDS[err.category] ?? 60;
    try {
      await this.redis.set(`${KEY_COOLDOWN_PREFIX}${keyId}`, err.category, 'EX', seconds);
      this.logger.warn(`Key 进入冷却 keyId=${keyId} category=${err.category} ${seconds}s`);
    } catch (redisErr) {
      this.logger.warn(
        `Key 冷却标记写入失败（fail-open 继续轮换）keyId=${keyId}: ${(redisErr as Error).message}`,
      );
    }
  }

  /**
   * 生成类幂等获取：SETNX 短窗口。
   * acquired=首次受理；duplicate=窗口内重复（调用方应拒绝）；
   * unavailable=Redis 异常（fail-open，调用方放行）。
   */
  async tryAcquireIdempotency(
    capability: string,
    requestId: string,
  ): Promise<IdempotencyResult> {
    if (!this.redis) return 'unavailable';
    const key = `${IDEMPOTENCY_PREFIX}${capability}:${requestId}`;
    try {
      const acquired = await this.redis.set(
        key,
        '1',
        'EX',
        IDEMPOTENCY_WINDOW_SECONDS,
        'NX',
      );
      return acquired === 'OK' ? 'acquired' : 'duplicate';
    } catch (err) {
      this.logger.warn(
        `幂等标记写入失败（fail-open 放行）key=${key}: ${(err as Error).message}`,
      );
      return 'unavailable';
    }
  }

  /** 冷却类别判定导出（供服务层事件语义复用） */
  static isCooldownCategory(category: AiKeyFailureCategory): boolean {
    return COOLDOWN_CATEGORIES.includes(category);
  }
}
