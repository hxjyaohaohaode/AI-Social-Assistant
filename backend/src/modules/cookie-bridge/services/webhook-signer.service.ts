import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Inject } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from '../../../common/lock/lock.constants';

/**
 * Webhook 签名验证服务。
 *
 * 设计意图：
 *   - 验证 Python 子系统发来的 Webhook 请求的合法性
 *   - HMAC-SHA256 签名（密钥仅 NestJS 与 Python 子系统持有）
 *   - 防篡改：signature = HMAC(secret, timestamp + nonce + raw_body)
 *   - 防重放：timestamp 5 分钟内有效 + nonce 10 分钟去重
 *   - 时序攻击防护：使用 timingSafeEqual 做签名比较
 *
 * P1 修复（验签顺序）：
 *   - HMAC 验签移到 nonce SETNX 之前：原实现先写 Redis 再验签，攻击者可用
 *     无效签名的高频请求耗尽 Redis 写入（nonce 键被垃圾占位），甚至把合法请求的
 *     nonce 抢先占位导致其被判为"重放"拒绝。现在只有验签通过的请求才会写入 nonce。
 *
 * 跳过验签（P1 收紧）：
 *   - 仅当显式配置环境变量 SKIP_WEBHOOK_VERIFY=true 时才跳过验签（任何环境），
 *     且启动时输出 WARN；原实现按 NODE_ENV!=='production' 自动跳过，
     容易在预发/测试环境意外裸奔。
 *   - 密钥未配置且未显式跳过时一律拒绝（fail-closed）。
 *
 * 信息时效: 截至 2026-07-27
 */
@Injectable()
export class WebhookSignerService {
  private readonly logger = new Logger(WebhookSignerService.name);
  private readonly secret: string;
  /** 显式跳过验签开关：仅接受字符串 'true'（默认关闭） */
  private readonly skipVerify: boolean;
  private readonly maxTimestampSkewMs = 5 * 60 * 1000; // 5 分钟
  private readonly nonceTtlSec = 10 * 60; // 10 分钟
  private readonly nonceKeyPrefix = 'cookie:webhook:nonce:';

  constructor(
    private readonly configService: ConfigService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {
    this.secret = this.configService.get<string>('COOKIE_AUTO_WEBHOOK_SECRET') ?? '';
    this.skipVerify = this.configService.get<string>('SKIP_WEBHOOK_VERIFY') === 'true';
    if (this.skipVerify) {
      this.logger.warn(
        'SKIP_WEBHOOK_VERIFY=true：Webhook 签名验证已被显式关闭，仅允许在本地联调使用，生产环境必须移除该配置！',
      );
    }
    if (!this.secret) {
      this.logger.error('COOKIE_AUTO_WEBHOOK_SECRET 未配置，所有未显式跳过验签的 Webhook 将被拒绝(fail-closed)');
    }
  }

  /**
   * 验证 Webhook 签名。
   *
   * 校验顺序（P1）：参数完整性 → 时间戳 → Nonce 形态 → HMAC 验签 → Nonce SETNX 去重。
   * 只有验签通过后才触碰 Redis（写 nonce），失败路径零写入。
   *
   * @param timestamp Unix 毫秒时间戳
   * @param nonce 随机字符串（至少 16 字符）
   * @param signature HMAC-SHA256 十六进制签名
   * @param rawBody 原始请求体字符串（未解析的 JSON）
   * @throws UnauthorizedException 验证失败
   */
  async verify(
    timestamp: number,
    nonce: string,
    signature: string,
    rawBody: string,
  ): Promise<void> {
    // 1. 显式跳过开关（默认 false；开启时已在启动期 WARN）
    if (this.skipVerify) {
      this.logger.debug('SKIP_WEBHOOK_VERIFY=true，跳过本次 Webhook 签名验证');
      return;
    }

    // 2. 密钥未配置一律拒绝（不再按 NODE_ENV 降级）
    if (!this.secret) {
      throw new UnauthorizedException('Webhook 签名密钥未配置');
    }

    // 3. 参数完整性检查
    if (!timestamp || !nonce || !signature || !rawBody) {
      throw new UnauthorizedException('Webhook 签名参数不完整');
    }

    // 4. 时间戳有效性检查（防重放）
    const now = Date.now();
    const skew = Math.abs(now - timestamp);
    if (skew > this.maxTimestampSkewMs) {
      this.logger.warn(
        `Webhook 时间戳超出有效范围: skew=${skew}ms max=${this.maxTimestampSkewMs}ms`,
      );
      throw new UnauthorizedException('Webhook 时间戳已过期');
    }

    // 5. Nonce 长度检查
    if (nonce.length < 16) {
      throw new UnauthorizedException('Webhook Nonce 长度不足');
    }

    // 6. HMAC 签名验证（P1：必须在写 Redis/SETNX 之前）
    const expectedSignature = this.computeSignature(timestamp, nonce, rawBody);
    if (!this.safeCompareSignatures(signature, expectedSignature)) {
      this.logger.warn(
        `Webhook 签名不匹配: received=${signature.slice(0, 8)}... expected=${expectedSignature.slice(0, 8)}...`,
      );
      throw new UnauthorizedException('Webhook 签名无效');
    }

    // 7. Nonce 去重检查（防重放，SETNX；仅对验签通过的请求执行）
    await this.checkNonceFreshness(nonce);
  }

  /**
   * 计算 HMAC-SHA256 签名。
   * 签名内容：timestamp + nonce + raw_body（拼接字符串）
   * 输出格式：小写十六进制
   */
  private computeSignature(timestamp: number, nonce: string, rawBody: string): string {
    const message = `${timestamp}${nonce}${rawBody}`;
    return createHmac('sha256', this.secret).update(message, 'utf8').digest('hex');
  }

  /**
   * 时序安全比较签名（防止 timing attack）。
   */
  private safeCompareSignatures(a: string, b: string): boolean {
    if (a.length !== b.length) return false;
    try {
      const bufA = Buffer.from(a, 'hex');
      const bufB = Buffer.from(b, 'hex');
      if (bufA.length !== bufB.length) return false;
      return timingSafeEqual(bufA, bufB);
    } catch {
      // 不是合法十六进制，降级为字符串比较（已通过长度检查）
      try {
        return timingSafeEqual(Buffer.from(a), Buffer.from(b));
      } catch {
        return false;
      }
    }
  }

  /**
   * Nonce 去重检查（Redis SET NX PX）。
   * 容错：Redis 不可用时仅记录警告，不阻塞请求（开发环境降级）。
   */
  private async checkNonceFreshness(nonce: string): Promise<void> {
    const key = `${this.nonceKeyPrefix}${nonce}`;
    try {
      const result = await this.redis.set(key, '1', 'PX', this.nonceTtlSec * 1000, 'NX');
      if (result !== 'OK') {
        this.logger.warn(`Webhook Nonce 已使用过，疑似重放攻击: ${nonce}`);
        throw new UnauthorizedException('Webhook 请求重复');
      }
    } catch (err) {
      if (err instanceof UnauthorizedException) throw err;
      // Redis 不可用：开发环境降级放行，生产环境拒绝
      if (process.env.NODE_ENV === 'production') {
        this.logger.error(`Redis 不可用，拒绝 Webhook: ${(err as Error).message}`);
        throw new UnauthorizedException('Nonce 检查服务不可用');
      }
      this.logger.warn(`Redis 不可用，开发环境跳过 Nonce 去重: ${(err as Error).message}`);
    }
  }

  /**
   * 生成签名（供测试用，NestJS 端正常不签名，只验证）。
   */
  signForTesting(timestamp: number, nonce: string, rawBody: string): string {
    if (!this.secret) {
      throw new Error('未配置 COOKIE_AUTO_WEBHOOK_SECRET，无法签名');
    }
    return this.computeSignature(timestamp, nonce, rawBody);
  }
}
