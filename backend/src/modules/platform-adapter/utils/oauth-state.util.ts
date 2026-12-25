import { Injectable, Logger, OnModuleInit, Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import type Redis from 'ioredis';
import { REDIS_DEFAULT_CLIENT } from '../../../common/redis/redis.module';

/**
 * OAuth State HMAC 签名工具（P0-08）
 *
 * 设计意图：
 *   1. 防止 OAuth CSRF 攻击：state 携带 HMAC-SHA256 签名，攻击者无法伪造
 *   2. 防止 state 重放：nonce 写入 Redis，校验后立即删除（一次性消耗）
 *   3. 防止 state 长期有效：时间戳 10 分钟窗口
 *   4. 防止时序攻击：HMAC 比对使用 crypto.timingSafeEqual
 *
 * State 格式：`base64url(JSON(payload)).base64url(HMAC-SHA256(secret, payloadB64))`
 * payload：`{ userId, nonce, ts }`，ts = Date.now()
 *
 * 依据：
 *   - RFC 6749 §10.12（OAuth CSRF 防护，state 参数必须不可猜测）
 *   - RFC 6749 §4.1.1（Authorization Request，state 推荐使用）
 *   信息时效：截至 2026-07-30
 *
 * Redis 键：`oauth:state:nonce:{nonce}`，TTL 10 分钟，值 = userId（可选审计）
 */

const OAUTH_STATE_TTL_SECONDS = 10 * 60;
const OAUTH_STATE_NONCE_KEY_PREFIX = 'oauth:state:nonce:';
const OAUTH_STATE_SECRET_MIN_BYTES = 32;
const OAUTH_STATE_MAX_FUTURE_MS = 60 * 1000;
const DEV_FALLBACK_SECRET = 'dev-only-oauth-state-secret-do-not-use-in-prod-32b!';

/** OAuth state payload 结构 */
export interface OauthStatePayload {
  /** 发起 OAuth 的用户 ID */
  userId: string;
  /** 一次性随机串（32 hex 字符 = 16 字节随机） */
  nonce: string;
  /** 生成时间戳（ms） */
  ts: number;
}

@Injectable()
export class OauthStateUtil implements OnModuleInit {
  private readonly logger = new Logger(OauthStateUtil.name);

  constructor(
    private readonly configService: ConfigService,
    @Inject(REDIS_DEFAULT_CLIENT) private readonly redis: Redis,
  ) {}

  /**
   * 启动时校验 OAUTH_STATE_SECRET（fail-closed）
   * 生产环境缺失或长度不足 → 抛错，应用启动失败
   */
  onModuleInit(): void {
    this.resolveSecret();
  }

  /**
   * 生成 OAuth state：`base64url(payload).base64url(hmac)`
   * 同时将 nonce 写入 Redis（TTL 10 分钟，SET NX 一次性消耗）用于一次性消耗
   *
   * 设计意图：
   *   - SET NX 保证 nonce 唯一性，碰撞（2^-128 概率）时抛错让上层重试
   *   - EX TTL 10 分钟，过期自动清理，避免 Redis 键堆积
   */
  async generateState(userId: string): Promise<string> {
    if (!userId || userId.trim().length === 0) {
      throw new Error('userId is required for oauth state generation');
    }
    const secret = this.resolveSecret();
    const payload: OauthStatePayload = {
      userId,
      nonce: randomBytes(16).toString('hex'),
      ts: Date.now(),
    };
    const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const hmacB64 = this.computeHmac(payloadB64, secret);
    const state = `${payloadB64}.${hmacB64}`;
    // SET NX: nonce 碰撞时返回 null,抛错让上层重试(概率 2^-128,实际不会触发)
    const setResult = await this.redis.set(
      `${OAUTH_STATE_NONCE_KEY_PREFIX}${payload.nonce}`,
      userId,
      'EX',
      OAUTH_STATE_TTL_SECONDS,
      'NX',
    );
    if (setResult !== 'OK') {
      throw new Error('oauth state nonce collision, please retry');
    }
    return state;
  }

  /**
   * 校验 OAuth state：签名 + 时间窗口 + nonce 一次性
   * 任一失败返回 null 并记录 warn 日志（含场景化日志关键字）
   */
  async verifyState(state: string): Promise<OauthStatePayload | null> {
    if (!state || typeof state !== 'string') {
      this.logger.warn('oauth state empty');
      return null;
    }
    const parts = state.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      this.logger.warn('oauth state format invalid');
      return null;
    }
    const [payloadB64, hmacB64] = parts;

    const secret = this.resolveSecret();
    const expectedHmacB64 = this.computeHmac(payloadB64, secret);
    if (!this.safeEqualBase64Url(hmacB64, expectedHmacB64)) {
      this.logger.warn('oauth state signature invalid');
      return null;
    }

    const payload = this.decodePayload(payloadB64);
    if (!payload) {
      this.logger.warn('oauth state payload invalid');
      return null;
    }

    const elapsed = Date.now() - payload.ts;
    if (elapsed > OAUTH_STATE_TTL_SECONDS * 1000) {
      this.logger.warn('oauth state expired');
      return null;
    }
    if (elapsed < -OAUTH_STATE_MAX_FUTURE_MS) {
      this.logger.warn('oauth state timestamp in future');
      return null;
    }

    const nonceKey = `${OAUTH_STATE_NONCE_KEY_PREFIX}${payload.nonce}`;
    const stored = await this.redis.get(nonceKey);
    if (!stored) {
      this.logger.warn('oauth state nonce already consumed');
      return null;
    }
    await this.redis.del(nonceKey);
    return payload;
  }

  /** 计算 HMAC-SHA256，输出 base64url */
  private computeHmac(message: string, secret: string): string {
    return createHmac('sha256', secret).update(message).digest('base64url');
  }

  /** 解码 payload JSON，失败返回 null */
  private decodePayload(payloadB64: string): OauthStatePayload | null {
    try {
      const json = Buffer.from(payloadB64, 'base64url').toString('utf8');
      const parsed = JSON.parse(json) as Partial<OauthStatePayload>;
      if (
        typeof parsed.userId !== 'string' ||
        typeof parsed.nonce !== 'string' ||
        typeof parsed.ts !== 'number' ||
        !parsed.userId ||
        !parsed.nonce
      ) {
        return null;
      }
      return parsed as OauthStatePayload;
    } catch {
      return null;
    }
  }

  /**
   * 恒定时间比对两个 base64url 字符串（防时序攻击）
   * 长度不同先返回 false（HMAC 长度固定，正常情况不会触发）
   */
  private safeEqualBase64Url(a: string, b: string): boolean {
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    if (bufA.length !== bufB.length) {
      return false;
    }
    try {
      return timingSafeEqual(bufA, bufB);
    } catch {
      return false;
    }
  }

  /**
   * 解析 OAUTH_STATE_SECRET（fail-closed）
   * 生产环境缺失或长度 <32 字节 → 抛错
   * 开发环境缺失 → 用默认 secret + warn（仍要求签名，便于本地调试）
   */
  private resolveSecret(): string {
    const secret =
      this.configService.get<string>('OAUTH_STATE_SECRET') ??
      process.env.OAUTH_STATE_SECRET ??
      '';
    const isProd = (process.env.NODE_ENV ?? '') === 'production';
    if (secret.length < OAUTH_STATE_SECRET_MIN_BYTES) {
      if (isProd) {
        throw new Error(
          `OAUTH_STATE_SECRET must be set and >= ${OAUTH_STATE_SECRET_MIN_BYTES} bytes in production (fail-closed)`,
        );
      }
      this.logger.warn(
        `OAUTH_STATE_SECRET missing or < ${OAUTH_STATE_SECRET_MIN_BYTES} bytes, using dev fallback. DO NOT use in production.`,
      );
      return DEV_FALLBACK_SECRET;
    }
    return secret;
  }
}
