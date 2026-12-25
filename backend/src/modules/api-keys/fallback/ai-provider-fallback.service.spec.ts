import { ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';
import type Redis from 'ioredis';
import {
  FallbackMatrixService,
  FallbackChainError,
} from '../../../common/fallback/fallback-matrix.service';
import { FallbackLayer } from '../../../common/fallback/fallback-strategy.types';
import { FallbackEventEntity } from '../../../common/fallback/fallback-event.entity';
import { ApiKeysService } from '../api-keys.service';
import { ApiKeyEntity } from '../entities/api-key.entity';
import { AiProviderFallbackService } from './ai-provider-fallback.service';
import { AiProviderKeyStateStore } from './ai-provider-key-state.store';
import {
  AiProviderCallError,
  AiKeyContext,
  KEY_COOLDOWN_PREFIX,
} from './ai-provider-fallback.types';

/**
 * AiProviderFallbackService 单元测试 — Task 3.3 故障注入专项
 *
 * 覆盖场景（对齐 tasks.md 3.3.4）：
 *   1. 主 Key 401/429 → 备 Key 接管成功（primary_key → backup_key 通道切换）
 *   2. 全 Key 失败 → 跨供应商降级（jimeng→tongyi，cross_provider 通道）
 *   3. 全链失败 → 明确失败态（FallbackChainError + "无具备该能力的可用供应商"）
 *      含 video 能力无降级供应商分支与 chat coze 执行器未接入分支
 *   4. 失败 Key 标记（Redis 冷却）与冷却期内跳过、冷却过期恢复
 *   5. env 回退（DB 无 Key）与 env 未配置明确失败
 *   6. 幂等：同 requestId 二次请求不重复调用供应商（仅生成类）
 *   7. Key 明文/密文零泄漏（outcome 与事件序列化断言）
 *
 * 测试架构：真实 FallbackMatrixService + 真实 AiProviderFallbackService +
 * 真实 AiProviderKeyStateStore，仅 mock 最外层（DB repo / Redis / 供应商 executor），
 * 保证轮换-降级-事件全链路行为真实。
 *
 * 信息时效：截至 2026-08-14
 */

/** 测试时间基线（固定时刻，推进模拟冷却过期） */
const BASE_MS = 1_780_000_000_000;

/** Key 明文样本（断言零泄漏的靶值） */
const PLAIN_KEY_1 = 'sk-plain-primary-001';
const PLAIN_KEY_2 = 'sk-plain-backup-002';
const PLAIN_TONGYI = 'sk-plain-tongyi-003';

function buildKeyEntity(overrides: Partial<ApiKeyEntity> = {}): ApiKeyEntity {
  const entity = new ApiKeyEntity();
  Object.assign(entity, {
    id: overrides.id ?? 'key-1',
    provider: 'deepseek',
    keyName: `Key ${overrides.id ?? 'key-1'}`,
    encryptedKey: `enc:ciphertext:${overrides.id ?? 'key-1'}`,
    isActive: true,
    createdAt: new Date(BASE_MS),
    usedToday: 0,
    lastResetAt: new Date(BASE_MS),
  }, overrides);
  return entity;
}

/** mock event repository（对齐 fallback-matrix.service.spec.ts 模式） */
function makeRepo(): { repo: { create: jest.Mock; save: jest.Mock }; savedEvents: unknown[] } {
  const savedEvents: unknown[] = [];
  return {
    savedEvents,
    repo: {
      create: jest.fn((e: unknown) => e),
      save: jest.fn(async (e: unknown) => {
        savedEvents.push(e);
        return e;
      }),
    },
  };
}

/**
 * mock Redis：内存 Map + TTL 语义（过期判定基于 Date.now）。
 * 支持 set(key, val) 与 set(key, val, 'EX', sec, 'NX')；get 检查过期。
 */
function buildRedisMock(): Redis & { _store: Map<string, string>; _expire: Map<string, number> } {
  const store = new Map<string, string>();
  const expire = new Map<string, number>();
  const mock = {
    _store: store,
    _expire: expire,
    get: jest.fn(async (key: string): Promise<string | null> => {
      const exp = expire.get(key);
      if (exp !== undefined && Date.now() >= exp) {
        store.delete(key);
        expire.delete(key);
        return null;
      }
      return store.get(key) ?? null;
    }),
    set: jest.fn(
      async (
        key: string,
        value: string,
        ...rest: unknown[]
      ): Promise<'OK' | null> => {
        // 签名 2/5：set(k, v) / set(k, v, 'EX', sec, 'NX')
        const isEx = rest[0] === 'EX';
        const seconds = isEx ? Number(rest[1]) : 0;
        const isNx = rest[isEx ? 2 : 0] === 'NX';
        if (isNx && store.has(key)) return null;
        store.set(key, value);
        if (isEx && seconds > 0) expire.set(key, Date.now() + seconds * 1000);
        return 'OK';
      },
    ),
  };
  return mock as unknown as Redis & {
    _store: Map<string, string>;
    _expire: Map<string, number>;
  };
}

/** mock ApiKeysService：按 provider 返回 Key 列表，解密返回固定明文 */
function buildApiKeysService(keysByProvider: Record<string, ApiKeyEntity[]>, plainById: Record<string, { apiKey: string; apiSecret?: string }>): ApiKeysService {
  return {
    loadActiveKeysByProvider: jest.fn(async (provider: string) => keysByProvider[provider] ?? []),
    getDecryptedKey: jest.fn(async (id: string) => {
      const plain = plainById[id];
      if (!plain) throw new Error(`解密失败 ${id}`);
      return plain;
    }),
    incrementUsage: jest.fn(async (_id: string) => undefined),
  } as unknown as ApiKeysService;
}

function buildConfigService(values: Record<string, unknown>): ConfigService {
  return {
    get: jest.fn().mockImplementation((key: string, defaultValue?: unknown) =>
      key in values ? values[key] : defaultValue,
    ),
  } as unknown as ConfigService;
}

describe('AiProviderFallbackService (Task 3.3 故障注入)', () => {
  let service: AiProviderFallbackService;
  let matrix: FallbackMatrixService;
  let redis: ReturnType<typeof buildRedisMock>;
  let savedEvents: unknown[];
  let apiKeys: ApiKeysService;
  // definite assignment：在 beforeEach 中创建，闭包 setNow 使用
  let dateNowSpy!: jest.SpyInstance;

  /** executor 收到的 Key 上下文序列（断言轮换顺序） */
  let receivedContexts: AiKeyContext[];
  /** 供应商执行器：按 keyId 抛错/返回 */
  let executorBehavior: (ctx: AiKeyContext) => Promise<string>;
  /** executor 总调用次数 */
  let executorCalls: number;

  const setNow = (seconds: number): void => {
    dateNowSpy.mockReturnValue(BASE_MS + seconds * 1000);
  };

  /** 标准 chat 执行器（deepseek） */
  const chatExecutors = () => ({
    deepseek: async (ctx: AiKeyContext) => {
      receivedContexts.push(ctx);
      executorCalls += 1;
      return executorBehavior(ctx);
    },
  });

  beforeEach(() => {
    dateNowSpy = jest.spyOn(Date, 'now');
    setNow(0);
    const { repo, savedEvents: events } = makeRepo();
    savedEvents = events;
    matrix = new FallbackMatrixService(
      repo as unknown as Repository<FallbackEventEntity>,
    );
    redis = buildRedisMock();
    apiKeys = buildApiKeysService(
      {
        deepseek: [buildKeyEntity({ id: 'key-1' }), buildKeyEntity({ id: 'key-2' })],
        jimeng: [buildKeyEntity({ id: 'jm-1', provider: 'jimeng' }), buildKeyEntity({ id: 'jm-2', provider: 'jimeng' })],
        tongyi: [buildKeyEntity({ id: 'ty-1', provider: 'tongyi' })],
        kling: [buildKeyEntity({ id: 'kl-1', provider: 'kling' })],
      },
      {
        'key-1': { apiKey: PLAIN_KEY_1 },
        'key-2': { apiKey: PLAIN_KEY_2 },
        'jm-1': { apiKey: 'ak-jm-1', apiSecret: 'sk-jm-1' },
        'jm-2': { apiKey: 'ak-jm-2', apiSecret: 'sk-jm-2' },
        'ty-1': { apiKey: PLAIN_TONGYI },
        'kl-1': { apiKey: 'ak-kl-1', apiSecret: 'sk-kl-1' },
      },
    );
    const keyState = new AiProviderKeyStateStore(redis);
    service = new AiProviderFallbackService(
      matrix,
      apiKeys,
      buildConfigService({}),
      keyState,
    );
    service.onModuleInit();
    receivedContexts = [];
    executorCalls = 0;
    executorBehavior = async () => 'ok';
  });

  afterEach(() => {
    dateNowSpy.mockRestore();
    jest.clearAllMocks();
  });

  // ============ 层注册 ============

  it('onModuleInit 注册 AI_PROVIDER 层（primary_key 通道，CLOSED 初始态）', () => {
    const snapshot = matrix.getLayerSnapshot(FallbackLayer.AI_PROVIDER);
    expect(snapshot).not.toBeNull();
    expect(snapshot?.activeChannel).toBe('primary_key');
    expect(snapshot?.state).toBe('CLOSED');
  });

  // ============ 1. 主 Key 失败 → 备 Key 接管 ============

  it('主 Key 401(auth_failed) → 备 Key 接管成功（channel=backup_key, degraded=true）', async () => {
    executorBehavior = async (ctx) => {
      if (ctx.keyId === 'key-1') throw new AiProviderCallError('deepseek', 'auth_failed', 401);
      return 'ok-by-backup';
    };
    const outcome = await service.execute({
      capability: 'chat', userId: 'user-1', executors: chatExecutors(),
    });

    expect(outcome.success).toBe(true);
    expect(outcome.value).toBe('ok-by-backup');
    expect(outcome.channel).toBe('backup_key');
    expect(outcome.degraded).toBe(true);
    // 轮换顺序：主 Key 先尝试，失败切备 Key
    expect(receivedContexts.map((c) => c.keyId)).toEqual(['key-1', 'key-2']);
    expect(receivedContexts[1].apiKey).toBe(PLAIN_KEY_2);
  });

  it('主 Key 429(rate_limited) → 备 Key 接管成功', async () => {
    executorBehavior = async (ctx) => {
      if (ctx.keyId === 'key-1') throw new AiProviderCallError('deepseek', 'rate_limited', 429);
      return 'ok-by-backup';
    };
    const outcome = await service.execute({
      capability: 'chat', userId: 'user-1', executors: chatExecutors(),
    });
    expect(outcome.success).toBe(true);
    expect(outcome.channel).toBe('backup_key');
    expect(receivedContexts.map((c) => c.keyId)).toEqual(['key-1', 'key-2']);
  });

  it('备 Key 承接主 Key 失败产生 triggered 事件（reason 含错误类别、无 Key 明文）', async () => {
    executorBehavior = async (ctx) => {
      if (ctx.keyId === 'key-1') throw new AiProviderCallError('deepseek', 'auth_failed', 401);
      return 'ok';
    };
    await service.execute({ capability: 'chat', userId: 'user-1', executors: chatExecutors() });

    const triggered = savedEvents.find(
      (e) => (e as { status: string }).status === 'triggered',
    ) as { reason: string; layer: string } | undefined;
    if (!triggered) throw new Error('expected triggered event');
    expect(triggered.layer).toBe('AI_PROVIDER');
    expect(triggered.reason).toContain('auth_failed');
  });

  // ============ 4. 失败 Key 标记与冷却 ============

  it('auth_failed 失败 Key 写入冷却标记（值=类别，TTL=1800s）', async () => {
    executorBehavior = async (ctx) => {
      if (ctx.keyId === 'key-1') throw new AiProviderCallError('deepseek', 'auth_failed', 401);
      return 'ok';
    };
    await service.execute({ capability: 'chat', userId: 'user-1', executors: chatExecutors() });

    expect(redis._store.get(`${KEY_COOLDOWN_PREFIX}key-1`)).toBe('auth_failed');
    expect(redis._expire.get(`${KEY_COOLDOWN_PREFIX}key-1`)).toBe(BASE_MS + 1800 * 1000);
  });

  it('rate_limited 失败 Key 冷却 60s（短冷却）', async () => {
    executorBehavior = async (ctx) => {
      if (ctx.keyId === 'key-1') throw new AiProviderCallError('deepseek', 'rate_limited', 429);
      return 'ok';
    };
    await service.execute({ capability: 'chat', userId: 'user-1', executors: chatExecutors() });
    expect(redis._store.get(`${KEY_COOLDOWN_PREFIX}key-1`)).toBe('rate_limited');
    expect(redis._expire.get(`${KEY_COOLDOWN_PREFIX}key-1`)).toBe(BASE_MS + 60 * 1000);
  });

  it('冷却期内跳过该 Key（下一次调用直接从备 Key 开始）', async () => {
    redis._store.set(`${KEY_COOLDOWN_PREFIX}key-1`, 'auth_failed');
    redis._expire.set(`${KEY_COOLDOWN_PREFIX}key-1`, BASE_MS + 1800 * 1000);

    const outcome = await service.execute({
      capability: 'chat', userId: 'user-1', executors: chatExecutors(),
    });
    expect(outcome.success).toBe(true);
    // key-1 处于冷却被跳过：primary 通道即 key-2
    expect(receivedContexts.map((c) => c.keyId)).toEqual(['key-2']);
    expect(outcome.channel).toBe('primary_key');
  });

  it('冷却过期后 Key 恢复可用（重新成为主 Key）', async () => {
    redis._store.set(`${KEY_COOLDOWN_PREFIX}key-1`, 'auth_failed');
    redis._expire.set(`${KEY_COOLDOWN_PREFIX}key-1`, BASE_MS + 60 * 1000);
    setNow(61); // 冷却过期

    const outcome = await service.execute({
      capability: 'chat', userId: 'user-1', executors: chatExecutors(),
    });
    expect(outcome.success).toBe(true);
    expect(receivedContexts.map((c) => c.keyId)).toEqual(['key-1']);
  });

  it('provider_error（如 5xx）不标记冷却（避免误杀健康 Key）', async () => {
    executorBehavior = async (ctx) => {
      if (ctx.keyId === 'key-1') throw new AiProviderCallError('deepseek', 'provider_error', 500);
      return 'ok';
    };
    await service.execute({ capability: 'chat', userId: 'user-1', executors: chatExecutors() });
    expect(redis._store.has(`${KEY_COOLDOWN_PREFIX}key-1`)).toBe(false);
  });

  // ============ 2. 全 Key 失败 → 跨供应商降级 ============

  it('同供应商全部 Key 失败 → 跨供应商降级（jimeng→tongyi，channel=cross_provider）', async () => {
    const contexts: AiKeyContext[] = [];
    const outcome = await service.execute<string>({
      capability: 'image',
      userId: 'user-1',
      executors: {
        jimeng: async (ctx) => {
          contexts.push(ctx);
          throw new AiProviderCallError('jimeng', 'auth_failed', 401);
        },
        tongyi: async (ctx) => {
          contexts.push(ctx);
          return 'ok-by-tongyi';
        },
      },
    });

    expect(outcome.success).toBe(true);
    expect(outcome.value).toBe('ok-by-tongyi');
    expect(outcome.channel).toBe('cross_provider');
    expect(outcome.degraded).toBe(true);
    // jimeng 双 Key 依序尝试 → tongyi
    expect(contexts.map((c) => c.keyId)).toEqual(['jm-1', 'jm-2', 'ty-1']);
  });

  // ============ 3. 全链失败 → 明确失败态 ============

  it('全链失败 → success=false + FallbackChainError + failed 事件', async () => {
    const outcome = await service.execute<string>({
      capability: 'image',
      userId: 'user-1',
      executors: {
        jimeng: async () => {
          throw new AiProviderCallError('jimeng', 'auth_failed', 401);
        },
        tongyi: async () => {
          throw new AiProviderCallError('tongyi', 'rate_limited', 429);
        },
      },
    });

    expect(outcome.success).toBe(false);
    expect(outcome.error).toBeInstanceOf(FallbackChainError);
    // explicit_failure 通道留下明确失败语义
    const explicitTrace = outcome.traces.find((t) => t.channel === 'explicit_failure');
    expect(explicitTrace?.error).toContain('无具备该能力(image)的可用供应商');
    // failed 事件落库
    const failed = savedEvents.find((e) => (e as { status: string }).status === 'failed');
    expect(failed).toBeDefined();
  });

  it('video 能力无降级供应商 → 明确失败（"kling 为唯一声明供应商"）', async () => {
    const outcome = await service.execute<string>({
      capability: 'video',
      userId: 'user-1',
      executors: {
        kling: async () => {
          throw new AiProviderCallError('kling', 'auth_failed', 401);
        },
      },
    });
    expect(outcome.success).toBe(false);
    const crossTrace = outcome.traces.find((t) => t.channel === 'cross_provider');
    expect(crossTrace?.error).toContain('无具备该能力(video)的可用降级供应商');
    expect(crossTrace?.error).toContain('kling 为唯一声明供应商');
  });

  it('chat 的 coze 执行器未接入 → 明确失败（"均未提供执行器"），不静默换模型', async () => {
    const outcome = await service.execute<string>({
      capability: 'chat',
      userId: 'user-1',
      executors: {
        deepseek: async () => {
          throw new AiProviderCallError('deepseek', 'auth_failed', 401);
        },
        // 未提供 coze 执行器
      },
    });
    expect(outcome.success).toBe(false);
    const crossTrace = outcome.traces.find((t) => t.channel === 'cross_provider');
    expect(crossTrace?.error).toContain('均未提供执行器');
  });

  // ============ 5. env 回退 ============

  it('DB 无 Key 时回退环境变量 Key（keyId=env:deepseek）', async () => {
    const emptyApiKeys = buildApiKeysService(
      { deepseek: [] },
      {},
    );
    const keyState = new AiProviderKeyStateStore(redis);
    const svc = new AiProviderFallbackService(
      matrix,
      emptyApiKeys,
      buildConfigService({ DEEPSEEK_API_KEY: 'sk-from-env' }),
      keyState,
    );
    svc.onModuleInit();

    const outcome = await svc.execute({
      capability: 'chat', userId: 'user-1', executors: chatExecutors(),
    });
    expect(outcome.success).toBe(true);
    expect(receivedContexts).toHaveLength(1);
    expect(receivedContexts[0].keyId).toBe('env:deepseek');
    expect(receivedContexts[0].apiKey).toBe('sk-from-env');
  });

  it('DB 与 env 均无 Key → 明确失败（"无可用 Key"）', async () => {
    const emptyApiKeys = buildApiKeysService({ deepseek: [] }, {});
    const keyState = new AiProviderKeyStateStore(redis);
    const svc = new AiProviderFallbackService(
      matrix,
      emptyApiKeys,
      buildConfigService({ DEEPSEEK_API_KEY: '' }),
      keyState,
    );
    svc.onModuleInit();

    const outcome = await svc.execute({
      capability: 'chat', userId: 'user-1', executors: chatExecutors(),
    });
    expect(outcome.success).toBe(false);
    expect(outcome.traces[0].error).toContain('无可用 Key');
  });

  // ============ 6. 幂等 ============

  it('同 requestId 二次请求直接拒绝（生成类，executor 仅调用 1 次）', async () => {
    const executors = {
      jimeng: async () => 'ok',
      tongyi: async () => 'ok-tongyi',
    };
    const first = await service.execute({
      capability: 'image', userId: 'user-1', requestId: 'req-001', executors,
    });
    expect(first.success).toBe(true);

    await expect(
      service.execute({ capability: 'image', userId: 'user-1', requestId: 'req-001', executors }),
    ).rejects.toThrow(ConflictException);
  });

  it('chat 能力不做幂等去重（流式对话可连续请求）', async () => {
    await service.execute({
      capability: 'chat', userId: 'user-1', requestId: 'req-chat-1', executors: chatExecutors(),
    });
    const second = await service.execute({
      capability: 'chat', userId: 'user-1', requestId: 'req-chat-1', executors: chatExecutors(),
    });
    expect(second.success).toBe(true);
    expect(executorCalls).toBe(2);
  });

  it('未提供 requestId 时跳过幂等检查', async () => {
    const first = await service.execute({
      capability: 'image', userId: 'user-1', executors: { jimeng: async () => 'ok' },
    });
    const second = await service.execute({
      capability: 'image', userId: 'user-1', executors: { jimeng: async () => 'ok' },
    });
    expect(first.success).toBe(true);
    expect(second.success).toBe(true);
  });

  // ============ 7. Key 明文零泄漏 ============

  it('outcome 与事件序列化均不含 Key 明文/密文（含加密前缀 enc: 均不出现）', async () => {
    executorBehavior = async (ctx) => {
      if (ctx.keyId === 'key-1') throw new AiProviderCallError('deepseek', 'auth_failed', 401);
      return 'ok';
    };
    const outcome = await service.execute({
      capability: 'chat', userId: 'user-1', executors: chatExecutors(),
    });
    const outcomeJson = JSON.stringify(outcome);
    const eventsJson = JSON.stringify(savedEvents);

    for (const json of [outcomeJson, eventsJson]) {
      expect(json).not.toContain(PLAIN_KEY_1);
      expect(json).not.toContain(PLAIN_KEY_2);
      expect(json).not.toContain('enc:ciphertext');
      expect(json).not.toContain('encryptedKey');
    }
  });

  it('全链失败时错误信息也不含 Key 明文', async () => {
    const outcome = await service.execute<string>({
      capability: 'chat',
      userId: 'user-1',
      executors: {
        deepseek: async () => {
          throw new AiProviderCallError('deepseek', 'auth_failed', 401);
        },
      },
    });
    expect(outcome.success).toBe(false);
    const errJson = JSON.stringify({
      message: outcome.error?.message,
      traces: outcome.traces,
    });
    expect(errJson).not.toContain(PLAIN_KEY_1);
    expect(errJson).not.toContain('sk-');
  });

  // ============ 用量落库 ============

  it('成功路径调用 incrementUsage 落用量', async () => {
    await service.execute({
      capability: 'chat', userId: 'user-1', executors: chatExecutors(),
    });
    expect(apiKeys.incrementUsage).toHaveBeenCalledWith('key-1');
  });
});
