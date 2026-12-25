import 'reflect-metadata';
import { CurrentUser } from './current-user.decorator';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import type { ExecutionContext } from '@nestjs/common';

/**
 * CurrentUser 参数装饰器分支覆盖测试（Task 6.1.1）
 *
 * 覆盖点：data 有值取 user 字段（含 user 缺失时的可选链）、data 缺省返回整个 user。
 * 实现说明：@nestjs/common v11 的 createParamDecorator 将工厂存入
 * ROUTE_ARGS_METADATA（定义在类构造器上、按方法名分组），此处提取后直接驱动。
 */

type Factory = (data: string | undefined, ctx: ExecutionContext) => unknown;

function ctxWith(user: unknown): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

class ProbeController {
  handle(@CurrentUser() full: unknown, @CurrentUser('id') onlyId: unknown): void {
    void full;
    void onlyId;
  }
}

function factories(): Map<number, Factory> {
  const entries = Reflect.getMetadata(ROUTE_ARGS_METADATA, ProbeController, 'handle') as Record<
    string,
    { index: number; factory: Factory }
  >;
  const map = new Map<number, Factory>();
  for (const entry of Object.values(entries)) {
    map.set(entry.index, entry.factory);
  }
  return map;
}

describe('CurrentUser 参数装饰器', () => {
  it('无属性名 → 返回整个 user 对象', () => {
    const user = { id: 'u-1', username: 'alice' };
    expect(factories().get(0)!(undefined, ctxWith(user))).toBe(user);
  });

  it('有属性名 → 返回该字段', () => {
    expect(factories().get(1)!('id', ctxWith({ id: 'u-1' }))).toBe('u-1');
  });

  it('user 缺失 + 属性名 → 可选链兜底 undefined（不抛错）', () => {
    expect(factories().get(1)!('id', ctxWith(undefined))).toBeUndefined();
  });
});