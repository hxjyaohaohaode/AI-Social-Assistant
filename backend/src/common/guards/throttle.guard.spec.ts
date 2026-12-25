import { ExecutionContext } from '@nestjs/common';
import { ThrottlerException, ThrottlerGuard } from '@nestjs/throttler';
import { CustomThrottlerGuard } from './throttle.guard';

/**
 * CustomThrottlerGuard 分支覆盖测试（Task 6.1.1）
 *
 * 覆盖点：按用户/IP 的跟踪键、GET 与写方法的 throttler 跳过矩阵、
 * 超限异常抛出与 tracker 构造。
 */

function httpContext(method: string, req: Record<string, unknown>): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ method, ...req }) }),
  } as unknown as ExecutionContext;
}

describe('CustomThrottlerGuard（身份维度限流）', () => {
  let guard: CustomThrottlerGuard;
  let superHandleRequest: jest.SpyInstance;

  beforeEach(() => {
    guard = new CustomThrottlerGuard({} as never, {} as never, {} as never);
    superHandleRequest = jest
      .spyOn(
        ThrottlerGuard.prototype as unknown as { handleRequest: (...a: unknown[]) => Promise<boolean> },
        'handleRequest',
      )
      .mockResolvedValue(true);
  });

  afterEach(() => {
    superHandleRequest.mockRestore();
  });

  describe('getTracker 身份维度', () => {
    it('已登录用户 → user:{id}', async () => {
      await expect(guard['getTracker']({ user: { id: 'u-1' }, ip: '1.1.1.1' })).resolves.toBe(
        'user:u-1',
      );
    });

    it('未登录 → ip:{ip}', async () => {
      await expect(guard['getTracker']({ ip: '2.2.2.2' })).resolves.toBe('ip:2.2.2.2');
    });
  });

  describe('handleRequest 方法×throttler 跳过矩阵', () => {
    it("POST 请求跳过 'get' throttler（不触达父类）", async () => {
      const result = await guard['handleRequest']({
        context: httpContext('POST', {}),
        throttler: { name: 'get' },
      } as never);
      expect(result).toBe(true);
      expect(superHandleRequest).not.toHaveBeenCalled();
    });

    it("GET 请求命中 'get' throttler → 交给父类", async () => {
      await guard['handleRequest']({
        context: httpContext('GET', {}),
        throttler: { name: 'get' },
      } as never);
      expect(superHandleRequest).toHaveBeenCalledTimes(1);
    });

    it("GET 请求跳过 'mutate' throttler（不触达父类）", async () => {
      const result = await guard['handleRequest']({
        context: httpContext('GET', {}),
        throttler: { name: 'mutate' },
      } as never);
      expect(result).toBe(true);
      expect(superHandleRequest).not.toHaveBeenCalled();
    });

    it("POST 请求命中 'mutate' throttler → 交给父类", async () => {
      await guard['handleRequest']({
        context: httpContext('POST', {}),
        throttler: { name: 'mutate' },
      } as never);
      expect(superHandleRequest).toHaveBeenCalledTimes(1);
    });

    it("其他命名 throttler（如 @Throttle 自定义）一律不跳过", async () => {
      await guard['handleRequest']({
        context: httpContext('GET', {}),
        throttler: { name: 'login' },
      } as never);
      expect(superHandleRequest).toHaveBeenCalledTimes(1);
    });
  });

  describe('throwThrottlingException', () => {
    it('抛出 ThrottlerException；已登录 tracker 取 user 维度', async () => {
      await expect(
        guard['throwThrottlingException'](httpContext('POST', { user: { id: 'u-9' }, url: '/x' }), {
          key: 'k',
        } as never) as unknown as Promise<never>,
      ).rejects.toThrow(ThrottlerException);
    });

    it('未登录 tracker 取 ip 维度', async () => {
      await expect(
        guard['throwThrottlingException'](httpContext('GET', { ip: '3.3.3.3', url: '/y' }), {
          key: 'k',
        } as never) as unknown as Promise<never>,
      ).rejects.toThrow(ThrottlerException);
    });
  });
});