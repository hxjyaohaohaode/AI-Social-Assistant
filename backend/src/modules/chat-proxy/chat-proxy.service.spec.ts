import { HttpException, HttpStatus, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type Redis from 'ioredis';
import { Repository } from 'typeorm';
import { ChatProxyService } from './chat-proxy.service';
import { ApiKeysService } from '../api-keys/api-keys.service';
import { ChatProxyPromptService } from './services/chat-proxy-prompt.service';
import { AiProviderFallbackService } from '../api-keys/fallback/ai-provider-fallback.service';
import { AiProviderKeyStateStore } from '../api-keys/fallback/ai-provider-key-state.store';
import { ApiKeyEntity } from '../api-keys/entities/api-key.entity';
import { FallbackMatrixService } from '../../common/fallback/fallback-matrix.service';
import { FallbackEventEntity } from '../../common/fallback/fallback-event.entity';

/**
 * ChatProxyService 单元测试（P0-06 + 2026-07-31 限流 Redis 迁移 + v2 Lua 原子化）
 *
 * 覆盖场景：
 *   1. checkRateLimit: 首次请求放行（Lua eval 返回 1）
 *   2. checkRateLimit: 3 秒内第二次请求抛 429（Lua eval 返回 2）
 *   3. checkRateLimit: 不同用户互不影响（Redis key 按 userId 隔离）
 *   4. checkRateLimit: userId 为空抛 UnauthorizedException
 *   5. checkRateLimit: Redis 不可达抛 ServiceUnavailableException（fail-closed）
 *   6. checkRateLimit: 调用 redis.eval 而非 incr/expire（验证 Lua 原子化）
 *   7. checkRateLimit: eval 参数正确（脚本、numkeys=1、key、TTL=3）
 *   8. maxTokensLimit: 默认 4096（CHAT_PROXY_MAX_TOKENS 未配置）
 *   9. maxTokensLimit: 自定义值（CHAT_PROXY_MAX_TOKENS=2048）
 *  10. maxTokensLimit: 非正数回退到 4096
 *  11. maxTokensLimit: NaN 回退到 4096
 *  12. createStream: API Key 未配置抛 ServiceUnavailableException
 *  13. createStream: 401/403 响应抛 UnauthorizedException
 *  14. createStream: 429 响应抛 HttpException(429)
 *  15. createStream: 其他非 2xx 抛 ServiceUnavailableException
 *
 * 设计意图（深度修复 v2）：
 *   - 限流改用 Redis Lua 脚本原子执行 INCR + EXPIRE，消除两步操作竞态
 *   - mock Redis 实现 eval 逻辑：首次调用返回 1 并记录 TTL，后续自增
 *   - 测试验证 service 调用 redis.eval（而非 incr/expire），确保原子化生效
 *   - fail-closed：Redis eval 抛错时 service 必须抛 ServiceUnavailableException
 *   - createStream 的网络调用通过 global.fetch mock 隔离，不发起真实请求
 *
 * 信息时效：截至 2026-07-31
 * 来源：
 *   - chat-proxy 安全收敛 spec（harden-all-audit-findings P0-06 + 限流 Redis 迁移）
 *   - Redis Lua scripting https://redis.io/docs/manual/patterns/distributed-locks/
 *   - ioredis eval API https://github.com/redis/ioredis#lua-scripting
 */

/**
 * 构造 mock ConfigService，按 key 返回配置值。
 */
function buildConfigService(values: Record<string, unknown>): ConfigService {
  return {
    get: jest.fn().mockImplementation((key: string, defaultValue?: unknown) => {
      if (key in values) {
        return values[key];
      }
      return defaultValue;
    }),
  } as unknown as ConfigService;
}

/**
 * 构造 mock ApiKeysService。
 *
 * - loadActiveKeysByProvider: 返回空数组（模拟数据库无 Key，回退到环境变量）
 * - getDecryptedKey/incrementUsage: 不应被调用（因 loadActiveKeys 返回空）
 */
function buildApiKeysService(_configuredKey: string): ApiKeysService {
  return {
    loadActiveKeysByProvider: jest.fn().mockResolvedValue([]),
    getDecryptedKey: jest.fn(),
    incrementUsage: jest.fn(),
  } as unknown as ApiKeysService;
}

/**
 * 构造 mock ChatProxyPromptService，buildSystemPrompt 返回固定字符串。
 */
function buildPromptService(): ChatProxyPromptService {
  return {
    buildSystemPrompt: jest.fn().mockResolvedValue('mock-system-prompt'),
    getApiKeysStatus: jest.fn().mockResolvedValue({}),
  } as unknown as ChatProxyPromptService;
}

/**
 * 构造 mock Redis，模拟 Lua eval 原子化 INCR + EXPIRE 行为。
 *
 * 设计意图（深度修复 v2）：
 *   - 维护内存 Map<string, number> 作为 Redis 键值存储
 *   - eval(script, numkeys, key, ttl)：模拟 Lua 脚本的原子行为
 *     * 键不存在时创建并返回 1，同时记录 TTL
 *     * 键存在时自增并返回新值（不再设置 TTL，模拟 Lua 脚本中 count==1 判断）
 *   - 支持注入 throwOnCall 模拟 Redis 不可达
 *
 * 实现说明：
 *   mock 的 eval 复刻生产 Lua 脚本语义：
 *     local count = redis.call('INCR', KEYS[1])
 *     if count == 1 then
 *       redis.call('EXPIRE', KEYS[1], ARGV[1])
 *     end
 *     return count
 *
 * @param throwOnCall 是否所有方法都抛错（模拟 Redis 不可达）
 */
function buildRedisMock(throwOnCall = false): Redis & {
  _store: Map<string, number>;
  _ttls: Map<string, number>;
} {
  const store = new Map<string, number>();
  const ttls = new Map<string, number>();
  const mock = {
    _store: store,
    _ttls: ttls,
    eval: jest.fn(async (
      _script: string,
      _numkeys: number,
      ...args: (string | number)[]
    ): Promise<number> => {
      if (throwOnCall) {
        throw new Error('Redis connection refused');
      }
      // 复刻 Lua 脚本语义：KEYS[1]=args[0], ARGV[1]=args[1]（numkeys=1）
      // 当 numkeys=1 时，args[0] 是 key，args[1] 是 TTL
      const key = String(args[0]);
      const ttl = Number(args[1]);
      const cur = store.get(key) ?? 0;
      const next = cur + 1;
      store.set(key, next);
      // 仅首次请求（count===1）时设置 TTL，与 Lua 脚本一致
      if (next === 1) {
        ttls.set(key, ttl);
      }
      return next;
    }),
    // 保留 incr/expire 以验证 service 不再调用它们（原子化回归测试）
    incr: jest.fn(async (): Promise<number> => {
      throw new Error('incr should not be called; use eval with Lua script');
    }),
    expire: jest.fn(async (): Promise<number> => {
      throw new Error('expire should not be called; use eval with Lua script');
    }),
    exists: jest.fn(async (_key: string): Promise<number> => 0),
    // Task 3.3：KeyStateStore 冷却查询使用（返回 null=无冷却；不影响限流用例）
    get: jest.fn(async (_key: string): Promise<string | null> => null),
    set: jest.fn(async () => 'OK'),
    del: jest.fn(async () => 1),
    disconnect: jest.fn(),
  };
  return mock as unknown as Redis & {
    _store: Map<string, number>;
    _ttls: Map<string, number>;
  };
}

describe('ChatProxyService (P0-06 安全收敛 + Redis 限流)', () => {
  let service: ChatProxyService;
  let configService: ConfigService;
  let apiKeysService: ApiKeysService;
  let promptService: ChatProxyPromptService;
  let redis: Redis;
  const originalFetch = global.fetch;

  afterEach(() => {
    // 恢复 global.fetch，避免污染其他测试
    global.fetch = originalFetch;
    jest.clearAllMocks();
  });

  // ============ checkRateLimit 限流测试（Redis Lua 原子化实现） ============

  describe('checkRateLimit (3 秒固定窗口限流, Redis Lua 原子 INCR + EXPIRE)', () => {
    beforeEach(() => {
      configService = buildConfigService({ DEEPSEEK_API_KEY: 'test-key' });
      apiKeysService = buildApiKeysService('test-key');
      promptService = buildPromptService();
      redis = buildRedisMock();
      service = new ChatProxyService(configService, apiKeysService, promptService, redis);
    });

    it('首次请求放行（Lua eval 返回 1，不抛错）', async () => {
      await expect(service.checkRateLimit('user-1')).resolves.toBeUndefined();
      // 验证调用的是 eval（原子化），而非 incr/expire（非原子）
      expect(redis.eval).toHaveBeenCalledTimes(1);
      expect(redis.incr).not.toHaveBeenCalled();
      expect(redis.expire).not.toHaveBeenCalled();
    });

    it('3 秒内第二次请求抛 HttpException(429)（Lua eval 返回 2）', async () => {
      await service.checkRateLimit('user-1');
      await expect(service.checkRateLimit('user-1')).rejects.toThrow(HttpException);
      try {
        await service.checkRateLimit('user-1');
        fail('应抛 429 异常');
      } catch (e) {
        expect((e as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
      }
    });

    it('错误信息为 "发送过于频繁，请稍后再试"', async () => {
      await service.checkRateLimit('user-1');
      try {
        await service.checkRateLimit('user-1');
        fail('应抛 429 异常');
      } catch (e) {
        expect((e as HttpException).message).toBe('发送过于频繁，请稍后再试');
      }
    });

    it('首次请求调用 eval 时传入正确的 TTL 参数（3 秒）', async () => {
      await service.checkRateLimit('user-1');
      // eval 参数：script, numkeys=1, key, ttl=3
      const evalCall = (redis.eval as jest.Mock).mock.calls[0];
      expect(evalCall[1]).toBe(1); // numkeys
      expect(evalCall[2]).toBe('chat-proxy:rate:user-1'); // KEYS[1]
      expect(evalCall[3]).toBe(3); // ARGV[1] = TTL
    });

    it('Lua 脚本内容包含 INCR 与 EXPIRE（原子化保证）', async () => {
      await service.checkRateLimit('user-1');
      const script = (redis.eval as jest.Mock).mock.calls[0][0] as string;
      expect(script).toContain("redis.call('INCR'");
      expect(script).toContain("redis.call('EXPIRE'");
      // 验证 EXPIRE 仅在 count==1 时执行（原子化核心逻辑）
      expect(script).toContain('if count == 1 then');
    });

    it('第二次请求仍调用 eval（不再调用 expire，原子化由 Lua 脚本内保证）', async () => {
      await service.checkRateLimit('user-1');
      (redis.eval as jest.Mock).mockClear();
      try {
        await service.checkRateLimit('user-1');
      } catch {
        // 预期抛 429
      }
      // 第二次请求仍通过 eval 原子调用，service 层不直接调用 expire
      expect(redis.eval).toHaveBeenCalledTimes(1);
      expect(redis.expire).not.toHaveBeenCalled();
    });

    it('不同用户互不影响（user-1 限流后 user-2 仍可请求）', async () => {
      await service.checkRateLimit('user-1');
      await expect(service.checkRateLimit('user-2')).resolves.toBeUndefined();
    });

    it('限流窗口按用户隔离（user-1 触发限流不影响 user-2 的首次请求）', async () => {
      await service.checkRateLimit('user-1');
      await service.checkRateLimit('user-2');
      // user-1 第二次仍应被限流
      await expect(service.checkRateLimit('user-1')).rejects.toThrow(HttpException);
      // user-2 第二次也应被限流（独立计数）
      await expect(service.checkRateLimit('user-2')).rejects.toThrow(HttpException);
    });

    it('userId 为空抛 UnauthorizedException', async () => {
      await expect(service.checkRateLimit('')).rejects.toThrow(HttpException);
      try {
        await service.checkRateLimit('');
        fail('应抛 401 异常');
      } catch (e) {
        expect((e as HttpException).getStatus()).toBe(HttpStatus.UNAUTHORIZED);
      }
      // userId 为空时不应调用 Redis
      expect(redis.eval).not.toHaveBeenCalled();
    });

    it('userId 为纯空格抛 UnauthorizedException', async () => {
      await expect(service.checkRateLimit('   ')).rejects.toThrow(HttpException);
      expect(redis.eval).not.toHaveBeenCalled();
    });
  });

  // ============ checkRateLimit fail-closed 测试 ============

  describe('checkRateLimit (fail-closed: Redis 不可达)', () => {
    beforeEach(() => {
      configService = buildConfigService({ DEEPSEEK_API_KEY: 'test-key' });
      apiKeysService = buildApiKeysService('test-key');
      promptService = buildPromptService();
      redis = buildRedisMock(true); // eval 抛错
      service = new ChatProxyService(configService, apiKeysService, promptService, redis);
    });

    it('Redis eval 抛错时，service 抛 ServiceUnavailableException(503)', async () => {
      await expect(service.checkRateLimit('user-1')).rejects.toThrow(ServiceUnavailableException);
    });
  });

  // ============ maxTokensLimit 配置测试 ============

  describe('maxTokensLimit (服务端配置上限)', () => {
    /**
     * 共用 helper：构造 service 并捕获 fetch 请求 body。
     *
     * 设计意图：通过容器对象 captured 持有 body 引用，
     * 避免 TypeScript 控制流将 let 变量收窄为 null（闭包赋值不被追踪）。
     */
    async function captureFetchBody(
      configValues: Record<string, unknown>,
    ): Promise<{ max_tokens?: number; model?: string; stream?: boolean }> {
      configService = buildConfigService(configValues);
      service = new ChatProxyService(
        configService,
        buildApiKeysService(configValues.DEEPSEEK_API_KEY as string),
        buildPromptService(),
        buildRedisMock(),
      );

      const captured: { body: Record<string, unknown> | null } = { body: null };
      (global.fetch as jest.Mock) = jest.fn().mockImplementation(async (_url: string, init: RequestInit) => {
        captured.body = JSON.parse(init.body as string) as Record<string, unknown>;
        return { ok: true, body: null, text: () => Promise.resolve('') };
      });

      try {
        await service.createStream(
          { messages: [{ role: 'user', content: 'hi' }] },
          'user-1',
        ).next();
      } catch {
        // 流可能抛 ServiceUnavailableException（body 为 null），忽略
      }

      return captured.body as { max_tokens?: number; model?: string; stream?: boolean };
    }

    it('默认值 4096（CHAT_PROXY_MAX_TOKENS 未配置时）', async () => {
      const body = await captureFetchBody({ DEEPSEEK_API_KEY: 'test-key' });
      expect(body.max_tokens).toBe(4096);
    });

    it('自定义值 2048（CHAT_PROXY_MAX_TOKENS=2048）', async () => {
      const body = await captureFetchBody({
        DEEPSEEK_API_KEY: 'test-key',
        CHAT_PROXY_MAX_TOKENS: 2048,
      });
      expect(body.max_tokens).toBe(2048);
    });

    it('非正数回退到 4096（CHAT_PROXY_MAX_TOKENS=-1）', async () => {
      const body = await captureFetchBody({
        DEEPSEEK_API_KEY: 'test-key',
        CHAT_PROXY_MAX_TOKENS: -1,
      });
      expect(body.max_tokens).toBe(4096);
    });

    it('NaN 回退到 4096（CHAT_PROXY_MAX_TOKENS=NaN）', async () => {
      const body = await captureFetchBody({
        DEEPSEEK_API_KEY: 'test-key',
        CHAT_PROXY_MAX_TOKENS: NaN,
      });
      expect(body.max_tokens).toBe(4096);
    });
  });

  // ============ createStream 错误路径测试 ============

  describe('createStream (错误路径)', () => {
    it('API Key 未配置（环境变量为空 + 数据库无 Key）→ 抛 ServiceUnavailableException', async () => {
      configService = buildConfigService({ DEEPSEEK_API_KEY: '' });
      apiKeysService = buildApiKeysService('');
      service = new ChatProxyService(configService, apiKeysService, buildPromptService(), buildRedisMock());

      const stream = service.createStream(
        { messages: [{ role: 'user', content: 'hi' }] },
        'user-1',
      );

      await expect(stream.next()).rejects.toThrow(ServiceUnavailableException);
    });

    it('DeepSeek API 返回 401 → 抛 UnauthorizedException（Key 无效提示）', async () => {
      configService = buildConfigService({ DEEPSEEK_API_KEY: 'invalid-key' });
      service = new ChatProxyService(
        configService,
        buildApiKeysService('invalid-key'),
        buildPromptService(),
        buildRedisMock(),
      );

      (global.fetch as jest.Mock) = jest.fn().mockResolvedValue({
        ok: false,
        status: 401,
        text: () => Promise.resolve('Unauthorized'),
      });

      const stream = service.createStream(
        { messages: [{ role: 'user', content: 'hi' }] },
        'user-1',
      );

      await expect(stream.next()).rejects.toThrow(UnauthorizedException);
    });

    it('DeepSeek API 返回 403 → 抛 UnauthorizedException', async () => {
      configService = buildConfigService({ DEEPSEEK_API_KEY: 'forbidden-key' });
      service = new ChatProxyService(
        configService,
        buildApiKeysService('forbidden-key'),
        buildPromptService(),
        buildRedisMock(),
      );

      (global.fetch as jest.Mock) = jest.fn().mockResolvedValue({
        ok: false,
        status: 403,
        text: () => Promise.resolve('Forbidden'),
      });

      const stream = service.createStream(
        { messages: [{ role: 'user', content: 'hi' }] },
        'user-1',
      );

      await expect(stream.next()).rejects.toThrow(UnauthorizedException);
    });

    it('DeepSeek API 返回 429 → 抛 HttpException(429)', async () => {
      configService = buildConfigService({ DEEPSEEK_API_KEY: 'test-key' });
      service = new ChatProxyService(
        configService,
        buildApiKeysService('test-key'),
        buildPromptService(),
        buildRedisMock(),
      );

      (global.fetch as jest.Mock) = jest.fn().mockResolvedValue({
        ok: false,
        status: 429,
        text: () => Promise.resolve('Too Many Requests'),
      });

      const stream = service.createStream(
        { messages: [{ role: 'user', content: 'hi' }] },
        'user-1',
      );

      try {
        await stream.next();
        fail('应抛 429 异常');
      } catch (e) {
        expect(e).toBeInstanceOf(HttpException);
        expect((e as HttpException).getStatus()).toBe(429);
      }
    });

    it('DeepSeek API 返回 500 → 抛 ServiceUnavailableException', async () => {
      configService = buildConfigService({ DEEPSEEK_API_KEY: 'test-key' });
      service = new ChatProxyService(
        configService,
        buildApiKeysService('test-key'),
        buildPromptService(),
        buildRedisMock(),
      );

      (global.fetch as jest.Mock) = jest.fn().mockResolvedValue({
        ok: false,
        status: 500,
        text: () => Promise.resolve('Internal Server Error'),
      });

      const stream = service.createStream(
        { messages: [{ role: 'user', content: 'hi' }] },
        'user-1',
      );

      await expect(stream.next()).rejects.toThrow(ServiceUnavailableException);
    });

    it('fetch 抛 AbortError（超时）→ 抛 ServiceUnavailableException', async () => {
      configService = buildConfigService({ DEEPSEEK_API_KEY: 'test-key' });
      service = new ChatProxyService(
        configService,
        buildApiKeysService('test-key'),
        buildPromptService(),
        buildRedisMock(),
      );

      const abortError = new Error('The operation was aborted');
      abortError.name = 'AbortError';
      (global.fetch as jest.Mock) = jest.fn().mockRejectedValue(abortError);

      const stream = service.createStream(
        { messages: [{ role: 'user', content: 'hi' }] },
        'user-1',
      );

      await expect(stream.next()).rejects.toThrow(ServiceUnavailableException);
    });

    it('请求 body 含 model="deepseek-v4-pro" 与 stream=true', async () => {
      configService = buildConfigService({ DEEPSEEK_API_KEY: 'test-key' });
      service = new ChatProxyService(
        configService,
        buildApiKeysService('test-key'),
        buildPromptService(),
        buildRedisMock(),
      );

      const captured: { body: Record<string, unknown> | null } = { body: null };
      (global.fetch as jest.Mock) = jest.fn().mockImplementation(async (_url: string, init: RequestInit) => {
        captured.body = JSON.parse(init.body as string) as Record<string, unknown>;
        return { ok: true, body: null, text: () => Promise.resolve('') };
      });

      try {
        await service.createStream(
          { messages: [{ role: 'user', content: 'hi' }] },
          'user-1',
        ).next();
      } catch {
        // 忽略
      }

      expect(captured.body?.model).toBe('deepseek-v4-pro');
      expect(captured.body?.stream).toBe(true);
    });

    it('Authorization header 携带 Bearer <apiKey>', async () => {
      configService = buildConfigService({ DEEPSEEK_API_KEY: 'my-secret-key' });
      service = new ChatProxyService(
        configService,
        buildApiKeysService('my-secret-key'),
        buildPromptService(),
        buildRedisMock(),
      );

      const captured: { headers: Record<string, string> | null } = { headers: null };
      (global.fetch as jest.Mock) = jest.fn().mockImplementation(async (_url: string, init: RequestInit) => {
        captured.headers = init.headers as Record<string, string>;
        return { ok: true, body: null, text: () => Promise.resolve('') };
      });

      try {
        await service.createStream(
          { messages: [{ role: 'user', content: 'hi' }] },
          'user-1',
        ).next();
      } catch {
        // 忽略
      }

      expect(captured.headers?.Authorization).toBe('Bearer my-secret-key');
    });
  });

  // ============ getApiKeysStatus 委托测试 ============

  describe('getApiKeysStatus (委托给 promptService)', () => {
    it('调用 promptService.getApiKeysStatus 并返回结果', async () => {
      configService = buildConfigService({ DEEPSEEK_API_KEY: 'test-key' });
      const mockStatus = { deepseek: { configured: true, provider: 'deepseek' } };
      promptService = {
        buildSystemPrompt: jest.fn(),
        getApiKeysStatus: jest.fn().mockResolvedValue(mockStatus),
      } as unknown as ChatProxyPromptService;
      service = new ChatProxyService(
        configService,
        buildApiKeysService('test-key'),
        promptService,
        buildRedisMock(),
      );

      const result = await service.getApiKeysStatus();
      expect(result).toBe(mockStatus);
      expect(promptService.getApiKeysStatus).toHaveBeenCalled();
    });
  });
});

// ============ Task 3.3: AI_PROVIDER 兜底矩阵路径 ============

/**
 * createStream 兜底矩阵路径测试（Task 3.3）
 *
 * 测试架构：真实 FallbackMatrixService + 真实 AiProviderFallbackService +
 * 真实 AiProviderKeyStateStore，mock 最外层（event repo / Redis / DB Key / fetch）。
 * 既有 281 基线用例走 4 参构造（无 fallback 注入）的 legacy 路径，行为不变；
 * 本组用例以 5 参构造（注入 fallback）验证矩阵路径的 Key 轮换与错误映射。
 *
 * 信息时效：截至 2026-08-14
 */
describe('ChatProxyService (Task 3.3 AI_PROVIDER 兜底矩阵路径)', () => {
  const PLAIN_1 = 'sk-chat-primary-111';
  const PLAIN_2 = 'sk-chat-backup-222';

  /** SSE 流 body（一段 content + [DONE]） */
  function sseBody(): ReadableStream<Uint8Array> {
    const payload =
      'data: {"choices":[{"delta":{"content":"你好"}}]}\n\n' +
      'data: {"choices":[{"delta":{"content":"矩阵"}}]}\n\n' +
      'data: [DONE]\n\n';
    return new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(payload));
        controller.close();
      },
    });
  }

  /** 构造注入真实兜底链的 ChatProxyService（deepseek 双 Key） */
  function buildServiceWithFallback(opts: {
    savedEvents: unknown[];
    redis: Redis;
    fetchImpl: unknown;
  }): ChatProxyService {
    const { savedEvents } = opts;
    const repo = {
      create: jest.fn((e: unknown) => e),
      save: jest.fn(async (e: unknown) => {
        savedEvents.push(e);
        return e;
      }),
    };
    const matrix = new FallbackMatrixService(
      repo as unknown as Repository<FallbackEventEntity>,
    );
    const mkEntity = (id: string): ApiKeyEntity => {
      const e = new ApiKeyEntity();
      Object.assign(e, {
        id, provider: 'deepseek', isActive: true,
        encryptedKey: `enc:${id}`, createdAt: new Date(),
      });
      return e;
    };
    const apiKeys = {
      loadActiveKeysByProvider: jest.fn(async () => [mkEntity('ck-1'), mkEntity('ck-2')]),
      getDecryptedKey: jest.fn(async (id: string) => ({
        apiKey: id === 'ck-1' ? PLAIN_1 : PLAIN_2,
      })),
      incrementUsage: jest.fn(async () => undefined),
    } as unknown as ApiKeysService;
    const fallback = new AiProviderFallbackService(
      matrix,
      apiKeys,
      buildConfigService({}), // env 不配置：确保走 DB Key
      new AiProviderKeyStateStore(opts.redis),
    );
    fallback.onModuleInit();
    (global.fetch as unknown) = opts.fetchImpl;

    return new ChatProxyService(
      buildConfigService({}),
      apiKeys,
      buildPromptService(),
      opts.redis,
      fallback,
    );
  }

  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.clearAllMocks();
  });

  it('主 Key 401 → 备 Key 接管：fetch 2 次、第二次携带备 Key、流式内容正常产出', async () => {
    const savedEvents: unknown[] = [];
    const calls: Array<{ auth: string }> = [];
    const fetchImpl = jest.fn(async (_url: string, init: RequestInit) => {
      calls.push({ auth: (init.headers as Record<string, string>).Authorization });
      if (calls.length === 1) {
        return { ok: false, status: 401, text: () => Promise.resolve('Unauthorized') };
      }
      return { ok: true, body: sseBody() };
    });

    const service = buildServiceWithFallback({
      savedEvents,
      redis: buildRedisMock(),
      fetchImpl,
    });

    const chunks: string[] = [];
    for await (const chunk of service.createStream(
      { messages: [{ role: 'user', content: 'hi' }] },
      'user-1',
    )) {
      chunks.push(chunk.content);
    }

    expect((fetchImpl as jest.Mock).mock.calls).toHaveLength(2);
    expect(calls[0].auth).toBe(`Bearer ${PLAIN_1}`);
    expect(calls[1].auth).toBe(`Bearer ${PLAIN_2}`);
    expect(chunks.join('')).toContain('你好');
    // 事件零 Key 明文（含密文前缀也不出现）
    const eventsJson = JSON.stringify(savedEvents);
    expect(eventsJson).not.toContain(PLAIN_1);
    expect(eventsJson).not.toContain(PLAIN_2);
    expect(eventsJson).not.toContain('enc:');
  });

  it('全链失败（双 Key 均 401 且无 coze 执行器）→ UnauthorizedException', async () => {
    const savedEvents: unknown[] = [];
    const fetchImpl = jest.fn(async () => ({
      ok: false,
      status: 401,
      text: () => Promise.resolve('Unauthorized'),
    }));
    const service = buildServiceWithFallback({
      savedEvents, redis: buildRedisMock(), fetchImpl,
    });

    const stream = service.createStream(
      { messages: [{ role: 'user', content: 'hi' }] },
      'user-1',
    );
    await expect(stream.next()).rejects.toThrow(UnauthorizedException);
    // 双 Key 各尝试一次
    expect((fetchImpl as jest.Mock).mock.calls).toHaveLength(2);
    // failed 事件落库且明确失败
    const failed = savedEvents.find((e) => (e as { status: string }).status === 'failed');
    expect(failed).toBeDefined();
  });

  it('流建立后中断不再重试（fetch 仅 1 次，读取失败直接抛出）', async () => {
    const brokenBody = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(new Error('stream broken mid-flight'));
      },
    });
    const fetchImpl = jest.fn(async () => ({ ok: true, body: brokenBody }));
    const service = buildServiceWithFallback({
      savedEvents: [], redis: buildRedisMock(), fetchImpl,
    });

    const stream = service.createStream(
      { messages: [{ role: 'user', content: 'hi' }] },
      'user-1',
    );
    await expect(stream.next()).rejects.toThrow('stream broken mid-flight');
    // 关键断言：越过"未产出 chunk 前"边界后失败不触发 Key 轮换重试
    expect((fetchImpl as jest.Mock).mock.calls).toHaveLength(1);
  });
});
