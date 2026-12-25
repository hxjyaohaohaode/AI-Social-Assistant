import { ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';
import type Redis from 'ioredis';
import {
  FallbackMatrixService,
} from '../../../common/fallback/fallback-matrix.service';
import { FallbackEventEntity } from '../../../common/fallback/fallback-event.entity';
import { ApiKeysService } from '../api-keys.service';
import { ApiKeyEntity } from '../entities/api-key.entity';
import { AiProviderFallbackService } from './ai-provider-fallback.service';
import { AiProviderKeyStateStore } from './ai-provider-key-state.store';
import type { AiKeyContext } from './ai-provider-fallback.types';

/**
 * AI 生成类 requestId 并发幂等测试 — Task 5.1 高频边界 d
 *
 * 既有覆盖（3.3 ai-provider-fallback.service.spec.ts）：同 requestId
 * "顺序"二次请求 → 第二次 409（executor 仅 1 次）。
 * 本 spec 补强"并发"路径：轮换瞬间（Key 冷却切换/客户端双击）两个请求
 * 同时到达，SETNX 必须只放行一个——供应商计费调用恰 1 次。
 *
 * 测试架构：与 3.3 spec 同构——真实 FallbackMatrixService + 真实
 * AiProviderFallbackService + 真实 AiProviderKeyStateStore + NX 语义
 * Redis mock，仅 mock DB repo 与供应商 executor。
 *
 * 信息时效：截至 2026-08-14
 */

function buildKeyEntity(overrides: Partial<ApiKeyEntity> = {}): ApiKeyEntity {
  const entity = new ApiKeyEntity();
  Object.assign(entity, {
    id: overrides.id ?? 'jm-1',
    provider: 'jimeng',
    keyName: `Key ${overrides.id ?? 'jm-1'}`,
    encryptedKey: `enc:ciphertext:${overrides.id ?? 'jm-1'}`,
    isActive: true,
    createdAt: new Date(),
    usedToday: 0,
    lastResetAt: new Date(),
  }, overrides);
  return entity;
}

/** NX 语义内存 Redis（与 3.3 spec 同构，真实 SET NX 原子性） */
function buildNxRedis(): Redis & { _store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    _store: store,
    get: async (key: string) => store.get(key) ?? null,
    set: async (key: string, value: string, ...rest: unknown[]): Promise<'OK' | null> => {
      const isEx = rest[0] === 'EX';
      const seconds = isEx ? Number(rest[1]) : 0;
      const isNx = rest[isEx ? 2 : 0] === 'NX';
      if (isNx && store.has(key)) return null;
      store.set(key, value);
      void seconds;
      return 'OK';
    },
  } as unknown as Redis & { _store: Map<string, string> };
}

describe('AI requestId 并发幂等（Task 5.1 边界 d）', () => {
  let service: AiProviderFallbackService;
  let redis: ReturnType<typeof buildNxRedis>;
  let executorCalls: number;
  let idempotencyKeyWrites: number;

  beforeEach(() => {
    const eventRepo = {
      create: jest.fn((e: unknown) => e),
      save: jest.fn(async (e: unknown) => e),
    };
    const matrix = new FallbackMatrixService(eventRepo as unknown as Repository<FallbackEventEntity>);
    redis = buildNxRedis();
    // 统计幂等键写入尝试次数（NX 拒绝也计一次尝试）
    // bind 后 ioredis 重载签名收紧，显式还原 mock 自身的宽松签名（...rest: unknown[]）
    const rawSet = redis.set.bind(redis) as (
      key: string,
      value: string,
      ...rest: unknown[]
    ) => Promise<'OK' | null>;
    idempotencyKeyWrites = 0;
    (redis as unknown as { set: unknown }).set = async (key: string, value: string, ...rest: unknown[]) => {
      if (key.includes('ai:idempotency:') || key.includes('idempot')) idempotencyKeyWrites += 1;
      return rawSet(key, value, ...rest);
    };
    const apiKeys = {
      loadActiveKeysByProvider: jest.fn(async (provider: string) =>
        provider === 'jimeng' ? [buildKeyEntity({ id: 'jm-1' })] : []),
      getDecryptedKey: jest.fn(async () => ({ apiKey: 'ak-jm-1', apiSecret: 'sk-jm-1' })),
      incrementUsage: jest.fn(async () => undefined),
    } as unknown as ApiKeysService;
    const config = {
      get: jest.fn((_key: string, defaultValue?: unknown) => defaultValue),
    } as unknown as ConfigService;
    const keyState = new AiProviderKeyStateStore(redis);
    service = new AiProviderFallbackService(matrix, apiKeys, config, keyState);
    service.onModuleInit();
    executorCalls = 0;
  });

  it('轮换瞬间同 requestId 并发 2 请求：仅 1 个到达供应商（executor 恰 1 次），另一个 409', async () => {
    const executors = {
      jimeng: async (_ctx: AiKeyContext) => {
        executorCalls += 1;
        return { image: 'ok' };
      },
    };
    const results = await Promise.allSettled([
      service.execute({ capability: 'image', userId: 'user-1', requestId: 'race-req-001', executors }),
      service.execute({ capability: 'image', userId: 'user-1', requestId: 'race-req-001', executors }),
    ]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(ConflictException);
    // 核心断言：供应商计费调用恰 1 次（重复发布/重复计费防线）
    expect(executorCalls).toBe(1);
  });

  it('并发后幂等窗口内第三次顺序请求仍 409（窗口持续生效）', async () => {
    const executors = {
      jimeng: async () => {
        executorCalls += 1;
        return { image: 'ok' };
      },
    };
    await Promise.allSettled([
      service.execute({ capability: 'image', userId: 'user-1', requestId: 'race-req-002', executors }),
      service.execute({ capability: 'image', userId: 'user-1', requestId: 'race-req-002', executors }),
    ]);
    await expect(
      service.execute({ capability: 'image', userId: 'user-1', requestId: 'race-req-002', executors }),
    ).rejects.toThrow(ConflictException);
    expect(executorCalls).toBe(1);
  });

  it('不同 requestId 并发互不影响（各 1 次供应商调用，均成功）', async () => {
    const executors = {
      jimeng: async () => {
        executorCalls += 1;
        return { image: 'ok' };
      },
    };
    const results = await Promise.allSettled([
      service.execute({ capability: 'image', userId: 'user-1', requestId: 'race-req-a', executors }),
      service.execute({ capability: 'image', userId: 'user-1', requestId: 'race-req-b', executors }),
    ]);
    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    expect(executorCalls).toBe(2);
  });
});