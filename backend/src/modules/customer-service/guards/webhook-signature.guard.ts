import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Inject } from '@nestjs/common';
import type { Request } from 'express';
import type Redis from 'ioredis';
import { REDIS_DEFAULT_CLIENT } from '../../../common/redis/redis.module';
import {
  validateWebhookTimestamp,
  getWebhookRawBody,
  computeWebhookSignature,
  compareSignaturesSafe,
  consumeWebhookSignature,
} from './webhook-signature.util';

/**
 * Webhook 签名校验 Guard
 *
 * 设计意图:
 *   为 customer-service webhook 端点提供 HMAC-SHA256 签名校验 + 时间窗口 + 一次性消耗。
 *   任何校验失败均返回 401,不执行业务逻辑(fail-closed)。
 *
 * 安全特性:
 *   1. HMAC-SHA256 防伪造
 *   2. ±5 分钟时间窗口防延迟重放
 *   3. Redis SET NX 一次性消耗防同一签名重放
 *   4. crypto.timingSafeEqual 防时序攻击
 *   5. 缺少必要头时立即拒绝(不进入校验流程)
 *
 * 信息时效:截至 2026-07-30
 * 依据:NestJS Guards 文档 + Node.js crypto 文档
 */
@Injectable()
export class WebhookSignatureGuard implements CanActivate {
  private readonly logger = new Logger(WebhookSignatureGuard.name);

  constructor(
    private readonly config: ConfigService,
    @Inject(REDIS_DEFAULT_CLIENT) private readonly redis: Redis,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const sig = req.header('X-Webhook-Signature');
    const tsHeader = req.header('X-Webhook-Timestamp');

    if (!sig) {
      this.logger.warn('webhook signature invalid: missing X-Webhook-Signature');
      throw new UnauthorizedException('webhook signature invalid');
    }

    const tsResult = validateWebhookTimestamp(tsHeader);
    if (!tsResult.ok) {
      this.logger.warn(
        `webhook timestamp out of window: ts=${tsHeader ?? 'undefined'}`,
      );
      throw new UnauthorizedException('webhook timestamp out of window');
    }

    const secret = this.config.get<string>('CUSTOMER_SERVICE_WEBHOOK_SECRET');
    if (!secret || secret.length < 32) {
      this.logger.error(
        'webhook signature invalid: secret missing or too short (<32 bytes)',
      );
      // fail-closed:生产环境 secret 缺失时拒绝所有 webhook
      throw new UnauthorizedException('webhook signature invalid');
    }

    const rawBody = getWebhookRawBody(req);
    const expected = computeWebhookSignature(secret, tsResult.ts, rawBody);
    if (!compareSignaturesSafe(sig, expected)) {
      this.logger.warn('webhook signature invalid: hmac mismatch');
      throw new UnauthorizedException('webhook signature invalid');
    }

    const consumed = await consumeWebhookSignature(this.redis, sig, this.logger);
    if (!consumed) {
      this.logger.warn('webhook replay rejected: signature already consumed');
      throw new UnauthorizedException('webhook replay rejected');
    }

    return true;
  }
}
