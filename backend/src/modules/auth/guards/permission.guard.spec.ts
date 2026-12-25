import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionGuard } from './permission.guard';
import {
  PERMISSIONS_KEY,
  OPERATION_KEY,
} from '../decorators/permissions.decorator';
import { IS_PUBLIC_KEY } from '../../../common/decorators/public.decorator';
import { ROLES_KEY } from '../../../common/decorators/roles.decorator';

/**
 * PermissionGuard 单元测试（auth 模块版本，P0-04/P0-05）
 *
 * 覆盖场景：
 *   1. @Public 路由直接放行（IS_PUBLIC_KEY=true）
 *   2. fail-closed：无权限元数据且非 @Public → 抛 ForbiddenException
 *   3. @Roles 装饰器存在时视为有授权元数据（不抛 missing metadata）
 *   4. super_admin 通配符 '*' 短路通过
 *   5. 菜单/数据权限 OR 逻辑（满足任一即通过）
 *   6. 菜单/数据权限缺失 → 抛 ForbiddenException
 *   7. 操作权限 AND 逻辑（必须全部满足）
 *   8. 操作权限缺失任一 → 抛 ForbiddenException
 *   9. 无角色用户（roleCodes 空且非 super_admin）→ 抛 ForbiddenException
 *  10. user 为 null → 抛 ForbiddenException
 *  11. 回退路径：user.userRoles.role.permissions 解析权限
 *  12. AuthenticatedUser.permissions 优先于 userRoles 解析
 *  13. @Roles + 用户无匹配角色 → 仍交由 PermissionGuard 判定（roles 字段仅用于元数据存在性）
 *
 * 信息时效：截至 2026-07-30
 * 来源：fail-closed 守卫 spec（harden-all-audit-findings P0-04.4）
 *       JWT 角色字段统一 spec（harden-all-audit-findings P0-05）
 */

/**
 * 构造 mock ExecutionContext，user 可为 null。
 *
 * 设计意图：PermissionGuard 仅读取 request.user 与 reflector 元数据，
 * 不依赖 Express 具体实现，故用最小化 mock 即可覆盖。
 */
function buildContext(user: unknown): ExecutionContext {
  const req = { user };
  return {
    switchToHttp: () => ({ getRequest: () => req }),
    getHandler: () => ({ name: 'handlerMethod' }),
    getClass: () => ({ name: 'MockController' }),
  } as unknown as ExecutionContext;
}

/**
 * 构造 mock Reflector，按 key 返回对应元数据。
 *
 * 用法：buildReflector({ [PERMISSIONS_KEY]: ['menu:dashboard'] })
 */
function buildReflector(metadata: Record<string, unknown>): Reflector {
  return {
    getAllAndOverride: jest.fn().mockImplementation((key: string) => metadata[key]),
  } as unknown as Reflector;
}

describe('PermissionGuard (auth 模块, P0-04/P0-05)', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  // ============ @Public 路由放行 ============

  it('@Public 路由直接放行（IS_PUBLIC_KEY=true）', () => {
    const reflector = buildReflector({ [IS_PUBLIC_KEY]: true });
    const guard = new PermissionGuard(reflector);
    const ctx = buildContext(null);

    expect(guard.canActivate(ctx)).toBe(true);
  });

  // ============ fail-closed：无权限元数据 ============

  it('fail-closed: 无任何权限元数据 → 抛 ForbiddenException', () => {
    const reflector = buildReflector({});
    const guard = new PermissionGuard(reflector);
    const ctx = buildContext({ id: 'u1', roleCodes: ['admin'], permissions: ['*'] });

    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('fail-closed: 错误信息包含路由描述（ControllerName.methodName）', () => {
    const reflector = buildReflector({});
    const guard = new PermissionGuard(reflector);
    const ctx = buildContext({ id: 'u1' });

    expect(() => guard.canActivate(ctx)).toThrow(/MockController\.handlerMethod/);
  });

  it('fail-closed: 空数组权限元数据等同无元数据 → 抛 ForbiddenException', () => {
    const reflector = buildReflector({
      [PERMISSIONS_KEY]: [],
      [OPERATION_KEY]: [],
      [ROLES_KEY]: [],
    });
    const guard = new PermissionGuard(reflector);
    const ctx = buildContext({ id: 'u1', permissions: ['*'] });

    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('@Roles 装饰器存在时视为有授权元数据（不抛 missing metadata）', () => {
    const reflector = buildReflector({
      [ROLES_KEY]: ['admin'],
    });
    const guard = new PermissionGuard(reflector);
    const ctx = buildContext({
      id: 'u1',
      roleCodes: ['admin'],
      permissions: ['data:own_accounts'],
    });

    // @Roles 装饰器存在时 PermissionGuard 不抛 missing metadata，
    // 但仍会执行用户权限校验：用户有 permissions 即通过
    expect(guard.canActivate(ctx)).toBe(true);
  });

  // ============ super_admin '*' 通配符短路 ============

  it('super_admin: permissions 含 "*" → 通过所有权限检查', () => {
    const reflector = buildReflector({
      [PERMISSIONS_KEY]: ['menu:ai_studio', 'menu:settings'],
      [OPERATION_KEY]: ['operation:publish_content'],
    });
    const guard = new PermissionGuard(reflector);
    const ctx = buildContext({
      id: 'u1',
      roleCodes: ['super_admin'],
      permissions: ['*'],
    });

    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('super_admin: roleCodes 含 super_admin 但 permissions 为空 → 仍拒绝（无角色用户）', () => {
    const reflector = buildReflector({
      [PERMISSIONS_KEY]: ['menu:dashboard'],
    });
    const guard = new PermissionGuard(reflector);
    const ctx = buildContext({
      id: 'u1',
      roleCodes: ['super_admin'],
      permissions: [],
    });

    // 设计意图：super_admin 短路依赖 permissions 含 '*'，
    // 若 permissions 为空且 roleCodes 含 super_admin 但无 '*'，
    // 仍按"无角色用户"逻辑拒绝（防止 super_admin 角色被滥用）
    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  // ============ 菜单/数据权限 OR 逻辑 ============

  it('菜单权限 OR 逻辑: 满足任一即通过', () => {
    const reflector = buildReflector({
      [PERMISSIONS_KEY]: ['menu:dashboard', 'menu:settings'],
    });
    const guard = new PermissionGuard(reflector);
    const ctx = buildContext({
      id: 'u1',
      roleCodes: ['viewer'],
      permissions: ['menu:dashboard'],
    });

    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('菜单权限缺失 → 抛 ForbiddenException，错误含所需权限', () => {
    const reflector = buildReflector({
      [PERMISSIONS_KEY]: ['menu:ai_studio'],
    });
    const guard = new PermissionGuard(reflector);
    const ctx = buildContext({
      id: 'u1',
      roleCodes: ['viewer'],
      permissions: ['menu:dashboard'],
    });

    expect(() => guard.canActivate(ctx)).toThrow(/menu:ai_studio/);
  });

  // ============ 操作权限 AND 逻辑 ============

  it('操作权限 AND 逻辑: 必须全部满足', () => {
    const reflector = buildReflector({
      [OPERATION_KEY]: ['operation:create', 'operation:publish'],
    });
    const guard = new PermissionGuard(reflector);
    const ctx = buildContext({
      id: 'u1',
      roleCodes: ['creator'],
      permissions: ['operation:create', 'operation:publish', 'operation:delete'],
    });

    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('操作权限缺失任一 → 抛 ForbiddenException，错误含缺失权限', () => {
    const reflector = buildReflector({
      [OPERATION_KEY]: ['operation:create', 'operation:publish'],
    });
    const guard = new PermissionGuard(reflector);
    const ctx = buildContext({
      id: 'u1',
      roleCodes: ['viewer'],
      permissions: ['operation:create'],
    });

    expect(() => guard.canActivate(ctx)).toThrow(/operation:publish/);
  });

  // ============ 菜单 + 操作权限组合 ============

  it('菜单 + 操作权限同时声明: 两者都需满足', () => {
    const reflector = buildReflector({
      [PERMISSIONS_KEY]: ['menu:content'],
      [OPERATION_KEY]: ['operation:publish'],
    });
    const guard = new PermissionGuard(reflector);
    const ctx = buildContext({
      id: 'u1',
      roleCodes: ['creator'],
      permissions: ['menu:content', 'operation:publish'],
    });

    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('菜单通过但操作缺失 → 抛 ForbiddenException', () => {
    const reflector = buildReflector({
      [PERMISSIONS_KEY]: ['menu:content'],
      [OPERATION_KEY]: ['operation:publish'],
    });
    const guard = new PermissionGuard(reflector);
    const ctx = buildContext({
      id: 'u1',
      roleCodes: ['viewer'],
      permissions: ['menu:content'],
    });

    expect(() => guard.canActivate(ctx)).toThrow(/operation:publish/);
  });

  // ============ 无角色用户拒绝 ============

  it('无角色用户: roleCodes 空且 permissions 空且非 super_admin → 拒绝', () => {
    const reflector = buildReflector({
      [PERMISSIONS_KEY]: ['menu:dashboard'],
    });
    const guard = new PermissionGuard(reflector);
    const ctx = buildContext({
      id: 'u1',
      roleCodes: [],
      permissions: [],
    });

    expect(() => guard.canActivate(ctx)).toThrow(/no roles assigned/);
  });

  it('权限校验: roleCodes 缺失但 permissions 非空 → 通过（permissions 优先于 roleCodes）', () => {
    const reflector = buildReflector({
      [PERMISSIONS_KEY]: ['menu:dashboard'],
    });
    const guard = new PermissionGuard(reflector);
    const ctx = buildContext({
      id: 'u1',
      permissions: ['menu:dashboard'],
    });

    // roleCodes 字段缺失时 extractRoleCodes 返回 []
    // 但 permissions 非空，故不会进入"无角色用户"分支，会通过权限检查
    expect(guard.canActivate(ctx)).toBe(true);
  });

  // ============ user 缺失 ============

  it('user 为 null → 抛 ForbiddenException（防御性检查）', () => {
    const reflector = buildReflector({
      [PERMISSIONS_KEY]: ['menu:dashboard'],
    });
    const guard = new PermissionGuard(reflector);
    const ctx = buildContext(null);

    expect(() => guard.canActivate(ctx)).toThrow(/用户未认证/);
  });

  it('user 为 undefined → 抛 ForbiddenException', () => {
    const reflector = buildReflector({
      [PERMISSIONS_KEY]: ['menu:dashboard'],
    });
    const guard = new PermissionGuard(reflector);
    const ctx = buildContext(undefined);

    expect(() => guard.canActivate(ctx)).toThrow(/用户未认证/);
  });

  // ============ 回退路径：UserEntity.userRoles 解析 ============

  it('回退路径: user.permissions 缺失时从 userRoles.role.permissions 解析', () => {
    const reflector = buildReflector({
      [PERMISSIONS_KEY]: ['menu:dashboard'],
    });
    const guard = new PermissionGuard(reflector);
    const ctx = buildContext({
      id: 'u1',
      roleCodes: ['viewer'],
      userRoles: [
        {
          role: {
            code: 'viewer',
            permissions: ['menu:dashboard', 'data:own_accounts'],
          },
        },
      ],
    });

    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('回退路径: userRoles 中含 super_admin 角色（permissions=["*"]）→ 短路通过', () => {
    const reflector = buildReflector({
      [PERMISSIONS_KEY]: ['menu:ai_studio'],
      [OPERATION_KEY]: ['operation:publish'],
    });
    const guard = new PermissionGuard(reflector);
    const ctx = buildContext({
      id: 'u1',
      roleCodes: ['super_admin'],
      userRoles: [
        {
          role: {
            code: 'super_admin',
            permissions: ['*'],
          },
        },
      ],
    });

    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('回退路径: userRoles 为空数组且 roleCodes 缺失 → 拒绝（无角色用户）', () => {
    const reflector = buildReflector({
      [PERMISSIONS_KEY]: ['menu:dashboard'],
    });
    const guard = new PermissionGuard(reflector);
    const ctx = buildContext({
      id: 'u1',
      userRoles: [],
    });

    expect(() => guard.canActivate(ctx)).toThrow(/no roles assigned/);
  });

  // ============ 优先级：AuthenticatedUser.permissions > userRoles ============

  it('优先级: user.permissions 非空时不回退到 userRoles', () => {
    const reflector = buildReflector({
      [PERMISSIONS_KEY]: ['menu:dashboard'],
    });
    const guard = new PermissionGuard(reflector);
    const ctx = buildContext({
      id: 'u1',
      roleCodes: ['viewer'],
      permissions: ['menu:dashboard'],
      // userRoles 故意配置不匹配的权限，验证不被读取
      userRoles: [
        {
          role: {
            code: 'viewer',
            permissions: ['menu:other'],
          },
        },
      ],
    });

    expect(guard.canActivate(ctx)).toBe(true);
  });

  // ============ 类型容错：permissions 数组含非字符串元素 ============

  it('容错: permissions 数组含非字符串元素时被过滤', () => {
    const reflector = buildReflector({
      [PERMISSIONS_KEY]: ['menu:dashboard'],
    });
    const guard = new PermissionGuard(reflector);
    const ctx = buildContext({
      id: 'u1',
      roleCodes: ['viewer'],
      // 故意混入非字符串
      permissions: ['menu:dashboard', 123, null, undefined, { code: 'x' }] as unknown as string[],
    });

    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('容错: roleCodes 数组含非字符串元素时被过滤', () => {
    const reflector = buildReflector({
      [PERMISSIONS_KEY]: ['menu:dashboard'],
    });
    const guard = new PermissionGuard(reflector);
    const ctx = buildContext({
      id: 'u1',
      roleCodes: ['viewer', 123, null, undefined] as unknown as string[],
      permissions: ['menu:dashboard'],
    });

    expect(guard.canActivate(ctx)).toBe(true);
  });

  // ============ Task 6.1.1 补充：describeRoute 未知控制器兜底 ============

  it('403 拒绝时 controller/handler 元数据缺失 → describeRoute 回退 UnknownController.unknown（148/149 分支）', () => {
    const reflector = buildReflector({ [PERMISSIONS_KEY]: ['menu:dashboard'] });
    const guard = new PermissionGuard(reflector);
    const ctx = {
      switchToHttp: () => ({ getRequest: () => ({ user: { id: 'u1', roleCodes: ['viewer'], permissions: ['menu:other'] } }) }),
      getHandler: () => undefined,
      getClass: () => undefined,
    } as unknown as ExecutionContext;

    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });
});