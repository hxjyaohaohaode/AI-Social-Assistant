import { ConfigService } from '@nestjs/config';
import { createHmac, randomBytes } from 'crypto';
import { OauthStateUtil, OauthStatePayload } from './oauth-state.util';

/**
 * OauthStateUtil 单元测试（P0-08）
 *
 * 覆盖四个场景（任务 P0-08.6 验证要求）：
 *   1. 合法 state → verifyState 返回 payload,nonce 被 Redis DEL 消耗
 *   2. 篡改 state → verifyState 返回 null,日志 oauth state signature invalid
 *   3. 过期 state → verifyState 返回 null,日志 oauth state expired
 *   4. 重放 nonce → 第二次 verifyState 返回 null,日志 oauth state nonce already consumed
 *
 * Mock 策略：
 *   - Redis：mock set/get/del 三个方法,通过 jest.Mock 控制返回值
 *   - ConfigService：mock get 返回固定的 OAUTH_STATE_SECRET
 *
 * 信息时效：截至 2026-07-30
 *   - 依据 RFC 6749 §10.12（OAuth CSRF 防护,state 必须不可猜测且一次性）
 */

const TEST_SECRET = 'test-oauth-state-secret-at-least-32-bytes-xxxxx';
const TEST_USER_ID = 'user-uuid-1234';

/** 构造已过期的 state(11 分钟前生成),用于测试过期场景 */
function buildExpiredState(util: OauthStateUtil, secret: string): string {
  const payload: OauthStatePayload = {
    userId: TEST_USER_ID,
    nonce: randomBytes(16).toString('hex'),
    ts: Date.now() - 11 * 60 * 1000, // 11 分钟前,超过 10 分钟窗口
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const hmacB64 = createHmac('sha256', secret).update(payloadB64).digest('base64url');
  return `${payloadB64}.${hmacB64}`;
}

/** 构造篡改签名的 state(替换 hmac 末位字符) */
function buildTamperedState(util: OauthStateUtil, secret: string): string {
  const payload: OauthStatePayload = {
    userId: TEST_USER_ID,
    nonce: randomBytes(16).toString('hex'),
    ts: Date.now(),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const hmacB64 = createHmac('sha256', secret).update(payloadB64).digest('base64url');
  // 翻转最后一位字符(a→b 或其他→a),保证长度相同但内容不同(触发 timingSafeEqual 不匹配)
  const lastChar = hmacB64[hmacB64.length - 1];
  const tamperedLast = lastChar === 'a' ? 'b' : 'a';
  const tamperedHmac = hmacB64.slice(0, -1) + tamperedLast;
  return `${payloadB64}.${tamperedHmac}`;
}

describe('OauthStateUtil', () => {
  let util: OauthStateUtil;
  let mockRedis: {
    set: jest.Mock;
    get: jest.Mock;
    del: jest.Mock;
  };
  let mockConfig: { get: jest.Mock };

  beforeEach(() => {
    // 默认 Redis mock:set 返回 'OK'(NX 成功),get 返回 userId,del 返回 1
    mockRedis = {
      set: jest.fn().mockResolvedValue('OK'),
      get: jest.fn().mockResolvedValue(TEST_USER_ID),
      del: jest.fn().mockResolvedValue(1),
    };
    mockConfig = {
      get: jest.fn().mockImplementation((key: string) => {
        if (key === 'OAUTH_STATE_SECRET') return TEST_SECRET;
        return undefined;
      }),
    };
    util = new OauthStateUtil(
      mockConfig as unknown as ConfigService,
      mockRedis as unknown as never,
    );
    // onModuleInit 在生产环境会校验 secret,测试环境 NODE_ENV 不是 production,
    // secret 长度足够,不会抛错
    util.onModuleInit();
  });

  // ============ 场景 1:合法 state ============

  it('合法 state：generateState → verifyState 返回 payload,nonce 被 DEL 一次性消耗', async () => {
    const state = await util.generateState(TEST_USER_ID);

    // SET NX 应被调用,TTL 600 秒
    expect(mockRedis.set).toHaveBeenCalledWith(
      expect.stringContaining('oauth:state:nonce:'),
      TEST_USER_ID,
      'EX',
      600,
      'NX',
    );

    // 首次校验应成功
    const result = await util.verifyState(state);
    expect(result).not.toBeNull();
    expect(result?.userId).toBe(TEST_USER_ID);
    expect(typeof result?.nonce).toBe('string');
    expect(result?.nonce.length).toBe(32); // 16 字节 hex = 32 字符
    expect(typeof result?.ts).toBe('number');
    expect(Date.now() - (result?.ts ?? 0)).toBeLessThan(5000); // 5 秒内生成

    // GET 应被调用一次(检查 nonce 是否存在)
    expect(mockRedis.get).toHaveBeenCalledTimes(1);
    // DEL 应被调用一次(一次性消耗)
    expect(mockRedis.del).toHaveBeenCalledTimes(1);
    expect(mockRedis.del).toHaveBeenCalledWith(
      expect.stringContaining('oauth:state:nonce:'),
    );
  });

  // ============ 场景 2:篡改 state ============

  it('篡改 state：HMAC 不匹配 → verifyState 返回 null,不消耗 Redis', async () => {
    const tamperedState = buildTamperedState(util, TEST_SECRET);

    const result = await util.verifyState(tamperedState);

    expect(result).toBeNull();
    // 签名校验失败时不应消耗 Redis(GET/DEL 不应被调用)
    expect(mockRedis.get).not.toHaveBeenCalled();
    expect(mockRedis.del).not.toHaveBeenCalled();
  });

  it('格式错误 state：缺少分隔符 → verifyState 返回 null', async () => {
    const result = await util.verifyState('invalid-state-no-separator');
    expect(result).toBeNull();
    expect(mockRedis.get).not.toHaveBeenCalled();
  });

  it('空 state：verifyState 返回 null', async () => {
    const result = await util.verifyState('');
    expect(result).toBeNull();
  });

  // ============ 场景 3:过期 state ============

  it('过期 state：ts 在 11 分钟前 → verifyState 返回 null,不消耗 Redis', async () => {
    const expiredState = buildExpiredState(util, TEST_SECRET);

    const result = await util.verifyState(expiredState);

    expect(result).toBeNull();
    // 过期校验失败时不应消耗 Redis(签名校验已通过,但时间窗口校验失败)
    expect(mockRedis.get).not.toHaveBeenCalled();
    expect(mockRedis.del).not.toHaveBeenCalled();
  });

  // ============ 场景 4:重放 nonce ============

  it('重放 nonce：Redis GET 返回 null(已被消耗) → verifyState 返回 null', async () => {
    // 先生成合法 state
    const state = await util.generateState(TEST_USER_ID);

    // 首次校验成功
    const firstResult = await util.verifyState(state);
    expect(firstResult).not.toBeNull();

    // 模拟第二次校验:Redis GET 返回 null(nonce 已被 DEL 消耗)
    mockRedis.get.mockResolvedValue(null);

    const secondResult = await util.verifyState(state);
    expect(secondResult).toBeNull();

    // 第二次仍调用 GET(检查 nonce 是否存在),但返回 null
    expect(mockRedis.get).toHaveBeenCalledTimes(2);
    // 第二次不应调用 DEL(nonce 已不存在,无需删除)
    expect(mockRedis.del).toHaveBeenCalledTimes(1);
  });

  // ============ 边界场景:userId 校验 ============

  it('generateState 空 userId → 抛错', async () => {
    await expect(util.generateState('')).rejects.toThrow('userId is required');
    await expect(util.generateState('   ')).rejects.toThrow('userId is required');
  });

  // ============ 边界场景:Redis SET NX 失败(碰撞) ============

  it('generateState nonce 碰撞(SET NX 返回 null) → 抛错让上层重试', async () => {
    mockRedis.set.mockResolvedValue(null); // 模拟 NX 失败(键已存在)
    await expect(util.generateState(TEST_USER_ID)).rejects.toThrow(
      'oauth state nonce collision',
    );
  });

  // ============ 边界场景:fail-closed ============

  it('生产环境 secret 缺失 → onModuleInit 抛错(fail-closed)', () => {
    const originalNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const emptyConfig = {
        get: jest.fn().mockReturnValue(undefined),
      };
      const emptyUtil = new OauthStateUtil(
        emptyConfig as unknown as ConfigService,
        mockRedis as unknown as never,
      );
      expect(() => emptyUtil.onModuleInit()).toThrow(/OAUTH_STATE_SECRET must be set/);
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
    }
  });

  it('生产环境 secret 长度不足 32 字节 → onModuleInit 抛错', () => {
    const originalNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const shortConfig = {
        get: jest.fn().mockReturnValue('short-secret-only-20-bytes'),
      };
      const shortUtil = new OauthStateUtil(
        shortConfig as unknown as ConfigService,
        mockRedis as unknown as never,
      );
      expect(() => shortUtil.onModuleInit()).toThrow(/OAUTH_STATE_SECRET must be set/);
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
    }
  });

  // ============ 边界场景:state 格式校验 ============

  it('payload JSON 损坏 → verifyState 返回 null', async () => {
    // 构造 payloadB64 为非法 JSON 的 state,hmac 用相同 secret 计算(绕过签名校验)
    const badPayloadB64 = Buffer.from('not-a-json', 'utf8').toString('base64url');
    const hmacB64 = createHmac('sha256', TEST_SECRET)
      .update(badPayloadB64)
      .digest('base64url');
    const badState = `${badPayloadB64}.${hmacB64}`;

    const result = await util.verifyState(badState);
    expect(result).toBeNull();
    expect(mockRedis.get).not.toHaveBeenCalled();
  });

  it('payload 缺少必填字段 → verifyState 返回 null', async () => {
    // 构造 payload 缺少 nonce 的 state
    const incompletePayload = { userId: TEST_USER_ID, ts: Date.now() };
    const payloadB64 = Buffer.from(JSON.stringify(incompletePayload), 'utf8').toString(
      'base64url',
    );
    const hmacB64 = createHmac('sha256', TEST_SECRET)
      .update(payloadB64)
      .digest('base64url');
    const incompleteState = `${payloadB64}.${hmacB64}`;

    const result = await util.verifyState(incompleteState);
    expect(result).toBeNull();
    expect(mockRedis.get).not.toHaveBeenCalled();
  });
});
