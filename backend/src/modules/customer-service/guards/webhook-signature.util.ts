import { Logger } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import type { Request } from 'express';
import type Redis from 'ioredis';

/**
 * Webhook 签名校验工具
 *
 * 设计意图:
 *   将 HMAC 计算与签名比对从 Guard 中拆分,便于单元测试 mock,也使 Guard 主体保持精简。
 *
 * 安全要点:
 *   1. 使用 crypto.timingSafeEqual 比对签名,防时序攻击
 *   2. 时间窗口 ±5 分钟(300 秒)防重放窗口
 *   3. Redis SET NX 一次性消耗签名,防同一签名被多次重放
 *
 * 信息时效:截至 2026-07-30
 * 依据:Node.js crypto 官方文档(timingSafeEqual 要求两端长度相等)
 *       https://nodejs.org/api/crypto.html#cryptotimingsafeequala-b
 */

/** 时间窗口 ±5 分钟(秒) */
export const WEBHOOK_TIMESTAMP_WINDOW_SECONDS = 300;

/** Redis 签名消耗键 TTL(秒),略大于时间窗口以覆盖延迟 */
export const WEBHOOK_REPLAY_TTL_SECONDS = 600;

/** Redis 签名消耗键前缀 */
export const WEBHOOK_REDIS_KEY_PREFIX = 'webhook:signature:';

/**
 * 校验时间戳是否在 ±5 分钟窗口内
 *
 * @param timestampHeader X-Webhook-Timestamp 头(Unix 秒字符串)
 * @returns 校验通过返回 { ok: true, ts: number },失败返回 { ok: false }
 */
export function validateWebhookTimestamp(
  timestampHeader: string | undefined,
): { ok: true; ts: number } | { ok: false } {
  if (!timestampHeader) {
    return { ok: false };
  }
  const ts = Number.parseInt(timestampHeader, 10);
  if (!Number.isFinite(ts) || ts <= 0) {
    return { ok: false };
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - ts) > WEBHOOK_TIMESTAMP_WINDOW_SECONDS) {
    return { ok: false };
  }
  return { ok: true, ts };
}

/**
 * 从请求对象获取 raw body 字节
 *
 * 设计意图:
 *   NestJS 默认不启用 rawBody: true(req.rawBody 不存在)。
 *   折衷方案:若 req.rawBody 存在则直接用,否则用 JSON.stringify(req.body) 重构造。
 *   局限:重构造的字节序列可能与客户端发送的原始字节不同(空格、key 顺序),
 *   要求客户端用紧凑 JSON 序列化(JSON.stringify 默认行为)签名。
 *   建议主控协调在 main.ts 启用 rawBody: true 以获得真正原始字节。
 *
 * @param req Express 请求对象
 * @returns raw body 字节,若 body 为空返回空 Buffer
 */
export function getWebhookRawBody(req: Request): Buffer {
  const rawBody = (req as unknown as { rawBody?: Buffer }).rawBody;
  if (rawBody && rawBody.length > 0) {
    return rawBody;
  }
  if (req.body === undefined || req.body === null) {
    return Buffer.alloc(0);
  }
  return Buffer.from(JSON.stringify(req.body));
}

/**
 * 计算 HMAC-SHA256 签名(hex)
 *
 * 签名格式:HMAC-SHA256(secret, `${timestamp}.${rawBody}`)
 *
 * @param secret 共享密钥
 * @param timestamp Unix 秒
 * @param rawBody 原始请求体字节
 * @returns hex 编码的签名
 */
export function computeWebhookSignature(
  secret: string,
  timestamp: number,
  rawBody: Buffer,
): string {
  const message = `${timestamp}.${rawBody.toString('utf8')}`;
  return createHmac('sha256', secret).update(message, 'utf8').digest('hex');
}

/**
 * 用 timingSafeEqual 比对两个 hex 签名
 *
 * 防时序攻击:比对耗时与签名长度相关,与签名内容无关。
 * 长度不等时返回 false(不调用 timingSafeEqual 避免抛错)。
 *
 * @param received 客户端传入的签名
 * @param expected 服务端计算的签名
 * @returns 是否匹配
 */
export function compareSignaturesSafe(
  received: string,
  expected: string,
): boolean {
  if (received.length !== expected.length) {
    return false;
  }
  const a = Buffer.from(received, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return timingSafeEqual(a, b);
}

/**
 * Redis 一次性消耗签名(防重放)
 *
 * 使用 SET key value NX EX <ttl> 实现:
 *   - NX:仅当 key 不存在时设置(若已存在,说明签名已被消耗,即重放)
 *   - EX <ttl>:设置过期时间(秒),自动清理
 *
 * @param redis Redis 客户端
 * @param signature 签名值(用作键的一部分)
 * @param logger 日志记录器
 * @returns true 表示首次消耗成功,false 表示重放(已存在)
 */
export async function consumeWebhookSignature(
  redis: Redis,
  signature: string,
  logger: Logger,
): Promise<boolean> {
  const key = WEBHOOK_REDIS_KEY_PREFIX + signature;
  try {
    const result = await redis.set(
      key,
      '1',
      'EX',
      WEBHOOK_REPLAY_TTL_SECONDS,
      'NX',
    );
    return result === 'OK';
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(`webhook replay check redis failed: ${msg}`);
    // fail-closed:Redis 不可达时拒绝,避免重放攻击
    return false;
  }
}
