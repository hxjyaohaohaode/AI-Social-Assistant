import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';

/**
 * RolesGuard 单元测试（P0-05）
 *
 * 覆盖场景：
 *   1. user.roleCodes 含所需 code → 通过
 *   2. user.roleCodes 不含所需 code → 拒绝
 *   3. 无 @Roles 装饰器 → 放行
 *   4. user 为 null → 拒绝
 *   5. 回退路径：user.roles（旧字段）含 code → 通过
 *   6. 回退路径：user.userRoles.role.code → 通过
 *   7. super_admin code 比对 → 通过
 *
 * 信息时效：截至 2026-07-30
 * 来源：JWT 角色字段统一 spec（harden-all-audit-findings P0-05）
 */

/** 构造 mock ExecutionContext */
function buildContext(user: unknown): ExecutionContext {
  const req = { user };
  return {
    switchToHttp: () => ({ getRequest: () => req }),
    getHandler: () => ({}),
    getClass: () => ({}),
  } as unknown as ExecutionContext;
}

describe('RolesGuard (P0-05 role code)', () => {
  let guard: RolesGuard;
  let reflector: { getAllAndOverride: jest.Mock };

  beforeEach(() => {
    reflector = { getAllAndOverride: jest.fn() };
    guard = new RolesGuard(reflector as unknown as Reflector);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('user.roleCodes 含所需 code → 通过', () => {
    reflector.getAllAndOverride.mockReturnValue(['super_admin']);
    const ctx = buildContext({ id: 'u1', roleCodes: ['super_admin', 'operator'] });

    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('user.roleCodes 不含所需 code → 拒绝', () => {
    reflector.getAllAndOverride.mockReturnValue(['super_admin']);
    const ctx = buildContext({ id: 'u1', roleCodes: ['viewer'] });

    expect(guard.canActivate(ctx)).toBe(false);
  });

  it('多个所需 code,任一匹配即通过(OR 逻辑)', () => {
    reflector.getAllAndOverride.mockReturnValue(['super_admin', 'admin']);
    const ctx = buildContext({ id: 'u1', roleCodes: ['admin'] });

    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('无 @Roles 装饰器 → 放行(返回 true)', () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);
    const ctx = buildContext({ id: 'u1', roleCodes: ['viewer'] });

    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('空 requiredRoles 数组 → 放行', () => {
    reflector.getAllAndOverride.mockReturnValue([]);
    const ctx = buildContext({ id: 'u1', roleCodes: ['viewer'] });

    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('user 为 null → 拒绝', () => {
    reflector.getAllAndOverride.mockReturnValue(['super_admin']);
    const ctx = buildContext(null);

    expect(guard.canActivate(ctx)).toBe(false);
  });

  it('user 为 undefined → 拒绝', () => {
    reflector.getAllAndOverride.mockReturnValue(['super_admin']);
    const ctx = buildContext(undefined);

    expect(guard.canActivate(ctx)).toBe(false);
  });

  it('回退路径: user.roleCodes 缺失但 user.roles 含 code → 通过', () => {
    reflector.getAllAndOverride.mockReturnValue(['admin']);
    const ctx = buildContext({ id: 'u1', roles: ['admin'] });

    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('回退路径: user.userRoles.role.code 含所需 code → 通过', () => {
    reflector.getAllAndOverride.mockReturnValue(['operator']);
    const ctx = buildContext({
      id: 'u1',
      userRoles: [
        { role: { code: 'operator' } },
        { role: { code: 'viewer' } },
      ],
    });

    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('回退路径: user.userRoles.role.code 不含所需 code → 拒绝', () => {
    reflector.getAllAndOverride.mockReturnValue(['super_admin']);
    const ctx = buildContext({
      id: 'u1',
      userRoles: [{ role: { code: 'viewer' } }],
    });

    expect(guard.canActivate(ctx)).toBe(false);
  });

  it('super_admin code 比对通过(与 P0-03 超管 code 一致)', () => {
    reflector.getAllAndOverride.mockReturnValue(['super_admin']);
    const ctx = buildContext({ id: 'u1', roleCodes: ['super_admin'] });

    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('user 对象无任何角色字段 → 拒绝', () => {
    reflector.getAllAndOverride.mockReturnValue(['super_admin']);
    const ctx = buildContext({ id: 'u1' });

    expect(guard.canActivate(ctx)).toBe(false);
  });

  it('roleCodes 数组含非字符串元素时被过滤', () => {
    reflector.getAllAndOverride.mockReturnValue(['admin']);
    const ctx = buildContext({
      id: 'u1',
      roleCodes: ['admin', 123, null, undefined, { code: 'x' }],
    });

    expect(guard.canActivate(ctx)).toBe(true);
  });
});
