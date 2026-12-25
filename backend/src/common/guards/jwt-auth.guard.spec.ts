import { AuthGuard } from '@nestjs/passport';
import type { ExecutionContext } from '@nestjs/common';
import { JwtAuthGuard } from './jwt-auth.guard';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import 'reflect-metadata';

/**
 * JwtAuthGuard 分支覆盖测试（Task 6.1.1）
 *
 * 覆盖点：@Public 路由直接放行（不触达 passport），非公开路由委托父类 AuthGuard('jwt')。
 */

function context(handler: object, controller: object): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => controller,
  } as unknown as ExecutionContext;
}

describe('JwtAuthGuard（公开路由豁免）', () => {
  let reflector: { getAllAndOverride: jest.Mock };
  let guard: JwtAuthGuard;
  let superCanActivate: jest.SpyInstance;

  beforeEach(() => {
    reflector = { getAllAndOverride: jest.fn() };
    guard = new JwtAuthGuard(reflector as never);
    const parentProto = Object.getPrototypeOf(Object.getPrototypeOf(guard)) as {
      canActivate: () => unknown;
    };
    superCanActivate = jest.spyOn(parentProto, 'canActivate').mockReturnValue(true);
  });

  afterEach(() => {
    superCanActivate.mockRestore();
  });

  it('@Public 装饰路由 → true，不触达 passport', () => {
    reflector.getAllAndOverride.mockReturnValue(true);
    const handler = function publicHandler(): void {};
    expect(guard.canActivate(context(handler, {}))).toBe(true);
    expect(reflector.getAllAndOverride).toHaveBeenCalledWith(IS_PUBLIC_KEY, [handler, {}]);
    expect(superCanActivate).not.toHaveBeenCalled();
  });

  it('非公开路由 → 委托父类 passport 校验', () => {
    reflector.getAllAndOverride.mockReturnValue(false);
    const handler = function securedHandler(): void {};
    expect(guard.canActivate(context(handler, {}))).toBe(true);
    expect(superCanActivate).toHaveBeenCalledTimes(1);
  });
});