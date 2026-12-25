import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'crypto';
import { WebhookSignatureGuard } from './webhook-signature.guard';
import { computeWebhookSignature, getWebhookRawBody } from './webhook-signature.util';

/**
 * WebhookSignatureGuard 单元测试（P0-07）
 *
 * 覆盖四个场景：
 *   1. 合法签名 → 通过
 *   2. 重放 → 401,日志 webhook replay rejected
 *   3. 时间窗口超限 → 401,日志 webhook timestamp out of window
 *   4. 篡改签名 → 401,日志 webhook signature invalid
 *
 * 信息时效：截至 2026-07-30
 */

const TEST_SECRET = 'test-secret-at-least-32-bytes-long-xxxxx';
const TEST_BODY = { sourceUserId: 'u1', content: 'hello' };

/** 构造 mock ExecutionContext */
function buildContext(
  signature: string,
  timestamp: number,
  body: unknown,
): ExecutionContext {
  const req = {
    header: (name: string): string | undefined => {
      if (name === 'X-Webhook-Signature') return signature;
      if (name === 'X-Webhook-Timestamp') return String(timestamp);
      return undefined;
    },
    body,
  };
  return {
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

/** 计算合法签名 */
function computeValidSignature(timestamp: number, body: unknown): string {
  const rawBody = Buffer.from(JSON.stringify(body));
  return computeWebhookSignature(TEST_SECRET, timestamp, rawBody);
}

describe('WebhookSignatureGuard', () => {
  let guard: WebhookSignatureGuard;
  let mockRedis: { set: jest.Mock };
  let mockConfig: { get: jest.Mock };

  beforeEach(() => {
    mockRedis = { set: jest.fn().mockResolvedValue('OK') };
    mockConfig = { get: jest.fn().mockReturnValue(TEST_SECRET) };
    guard = new WebhookSignatureGuard(
      mockConfig as unknown as ConfigService,
      mockRedis as unknown as never,
    );
  });

  it('合法签名：正确 secret + 正确 timestamp + 正确 HMAC → 通过', async () => {
    const ts = Math.floor(Date.now() / 1000);
    const sig = computeValidSignature(ts, TEST_BODY);
    const ctx = buildContext(sig, ts, TEST_BODY);

    const result = await guard.canActivate(ctx);
    expect(result).toBe(true);
    expect(mockRedis.set).toHaveBeenCalledWith(
      `webhook:signature:${sig}`,
      '1',
      'EX',
      600,
      'NX',
    );
  });

  it('重放：相同签名第二次请求 → 401 webhook replay rejected', async () => {
    const ts = Math.floor(Date.now() / 1000);
    const sig = computeValidSignature(ts, TEST_BODY);
    // 模拟 Redis SET NX 返回 null（键已存在，签名已被消耗）
    mockRedis.set.mockResolvedValue(null);
    const ctx = buildContext(sig, ts, TEST_BODY);

    await expect(guard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);
    await expect(guard.canActivate(ctx)).rejects.toThrow('webhook replay rejected');
  });

  it('时间窗口超限：timestamp 偏离 ±5 分钟 → 401', async () => {
    // 偏离 10 分钟（600 秒），超过 5 分钟窗口
    const ts = Math.floor(Date.now() / 1000) - 600;
    const sig = computeValidSignature(ts, TEST_BODY);
    const ctx = buildContext(sig, ts, TEST_BODY);

    await expect(guard.canActivate(ctx)).rejects.toThrow(
      'webhook timestamp out of window',
    );
    // 时间窗口校验失败时不应调用 Redis
    expect(mockRedis.set).not.toHaveBeenCalled();
  });

  it('篡改签名：HMAC 不匹配 → 401 webhook signature invalid', async () => {
    const ts = Math.floor(Date.now() / 1000);
    const tamperedSig = 'a'.repeat(64); // 长度匹配但内容错误
    const ctx = buildContext(tamperedSig, ts, TEST_BODY);

    await expect(guard.canActivate(ctx)).rejects.toThrow('webhook signature invalid');
    // 签名校验失败时不应消耗 Redis
    expect(mockRedis.set).not.toHaveBeenCalled();
  });

  it('缺少 X-Webhook-Signature 头 → 401', async () => {
    const ts = Math.floor(Date.now() / 1000);
    const ctx = buildContext('', ts, TEST_BODY);

    await expect(guard.canActivate(ctx)).rejects.toThrow('webhook signature invalid');
  });

  it('生产环境 secret 缺失 → 401（fail-closed）', async () => {
    mockConfig.get.mockReturnValue(undefined);
    const ts = Math.floor(Date.now() / 1000);
    const sig = computeValidSignature(ts, TEST_BODY);
    const ctx = buildContext(sig, ts, TEST_BODY);

    await expect(guard.canActivate(ctx)).rejects.toThrow('webhook signature invalid');
  });

  it('Redis 不可达 → 401（fail-closed，防重放绕过）', async () => {
    mockRedis.set.mockRejectedValue(new Error('connection refused'));
    const ts = Math.floor(Date.now() / 1000);
    const sig = computeValidSignature(ts, TEST_BODY);
    const ctx = buildContext(sig, ts, TEST_BODY);

    await expect(guard.canActivate(ctx)).rejects.toThrow('webhook replay rejected');
  });
});

describe('webhook-signature.util', () => {
  it('computeWebhookSignature 与客户端一致', () => {
    const ts = 1700000000;
    const rawBody = Buffer.from(JSON.stringify(TEST_BODY));
    const expected = createHmac('sha256', TEST_SECRET)
      .update(`${ts}.${rawBody.toString('utf8')}`, 'utf8')
      .digest('hex');
    expect(computeWebhookSignature(TEST_SECRET, ts, rawBody)).toBe(expected);
  });

  it('getWebhookRawBody 优先用 req.rawBody', () => {
    const buf = Buffer.from('raw-bytes');
    const req = { rawBody: buf, body: TEST_BODY } as never;
    expect(getWebhookRawBody(req)).toBe(buf);
  });

  it('getWebhookRawBody 回退到 JSON.stringify(req.body)', () => {
    const req = { body: TEST_BODY } as never;
    const result = getWebhookRawBody(req);
    expect(result.toString('utf8')).toBe(JSON.stringify(TEST_BODY));
  });

  it('validateWebhookTimestamp 拒绝非数字', async () => {
    const { validateWebhookTimestamp } = await import('./webhook-signature.util');
    expect(validateWebhookTimestamp('abc').ok).toBe(false);
    expect(validateWebhookTimestamp(undefined).ok).toBe(false);
    expect(validateWebhookTimestamp('-100').ok).toBe(false);
  });
});
