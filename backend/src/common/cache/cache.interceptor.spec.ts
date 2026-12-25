/**
 * CacheInterceptor actorScope 隔离机制单测（2026-08-23 P2）。
 *
 * 背景：@Cacheable 默认生成全局 key，多用户共享同一缓存条目，
 * 存在 A 用户命中 B 用户数据（越权泄露）风险。新增 { actorScope: true }
 * 选项后，缓存 key 自动追加 ':actor:{user.id}'；analytics 现有全局
 * @Cacheable 保持不变，本机制仅作为后续按用户隔离的安全能力。
 */
import 'reflect-metadata';
import { lastValueFrom, of } from 'rxjs';
import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CACHEABLE_KEY, Cacheable } from '../decorators/cache.decorator';
import { CacheInterceptor } from './cache.interceptor';
import { CacheService } from './cache.service';

function buildContext(user?: { id: string }): ExecutionContext {
  const request = { user, params: {}, query: {} };
  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => function handlerName() {},
    getClass: () => class TempClass {},
    getArgs: () => [],
  } as unknown as ExecutionContext;
}

describe('CacheInterceptor actorScope（P2 安全机制）', () => {
  let reflectorGet: jest.Mock;
  let cacheGet: jest.Mock;
  let cacheSet: jest.Mock;
  let interceptor: CacheInterceptor;

  beforeEach(() => {
    reflectorGet = jest.fn().mockReturnValue(undefined);
    cacheGet = jest.fn().mockReturnValue(null);
    cacheSet = jest.fn();
    const cacheService = {
      get: cacheGet,
      set: cacheSet,
      clear: jest.fn(),
    } as unknown as CacheService;
    interceptor = new CacheInterceptor({ get: reflectorGet } as unknown as Reflector, cacheService);
  });

  it('@Cacheable 不带 actorScope：不同用户共享同一全局 key（保持现状兼容）', async () => {
    reflectorGet.mockReturnValue({ key: 'dash:overview', ttl: 1000 });

    await lastValueFrom(interceptor.intercept(buildContext({ id: 'user-a' }), { handle: () => of('x') }));
    const keyA = lastSetKey(cacheSet);

    await lastValueFrom(interceptor.intercept(buildContext({ id: 'user-b' }), { handle: () => of('y') }));
    const keyB = lastSetKey(cacheSet);

    expect(keyA).toBe(keyB);
    expect(keyA).not.toContain('actor');
  });

  it('@Cacheable(key, ttl, { actorScope: true })：key 追加请求用户 ID，用户间互不命中', async () => {
    reflectorGet.mockReturnValue({ key: 'dash:overview', ttl: 1000, actorScope: true });

    await lastValueFrom(
      interceptor.intercept(buildContext({ id: 'user-a' }), { handle: () => of('a-data') }),
    );
    const keyA = lastSetKey(cacheSet);
    expect(keyA).toContain('actor:user-a');

    // user-b 的读写均落在自己的桶
    let keyReadForB = '';
    cacheGet.mockImplementation((k: string) => {
      keyReadForB = k;
      return null;
    });
    await lastValueFrom(
      interceptor.intercept(buildContext({ id: 'user-b' }), { handle: () => of('b-data') }),
    );
    expect(keyReadForB).toContain('actor:user-b');
    expect(keyReadForB).not.toBe(keyA);
    expect(lastSetKey(cacheSet)).toBe(keyReadForB);
  });

  it('actorScope=true 且未登录：统一落到 anonymous 桶', async () => {
    reflectorGet.mockReturnValue({ key: 'pub:data', actorScope: true });
    await lastValueFrom(
      interceptor.intercept(buildContext(undefined), { handle: () => of(1) }),
    );
    expect(lastSetKey(cacheSet)).toContain('actor:anonymous');
  });

  it('装饰器元数据：Cacheable 第三参写入 actorScope', () => {
    const decorator = Cacheable('k', 1000, { actorScope: true }) as MethodDecorator;
    class Tmp {
      @decorator
      handler() {}
    }
    const meta = Reflect.getMetadata(CACHEABLE_KEY, Tmp.prototype.handler) as {
      key: string;
      actorScope?: boolean;
    };
    expect(meta.actorScope).toBe(true);
    expect(meta.key).toBe('k');
  });
});

// ---- helpers ----
function lastSetKey(setMock: jest.Mock): string {
  const calls = setMock.mock.calls;
  expect(calls.length).toBeGreaterThan(0);
  return String(calls[calls.length - 1][0]);
}
