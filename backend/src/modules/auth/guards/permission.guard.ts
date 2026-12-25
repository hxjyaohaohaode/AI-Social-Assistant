import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PERMISSIONS_KEY, OPERATION_KEY } from '../decorators/permissions.decorator';
import { IS_PUBLIC_KEY } from '../../../common/decorators/public.decorator';
import { ROLES_KEY } from '../../../common/decorators/roles.decorator';
import type { UserEntity } from '../../../database/entities/user.entity';
import type { RoleEntity } from '../../../database/entities/role.entity';

/**
 * 权限守卫 — P0-05 基于权限代码进行细粒度访问控制。
 *
 * 设计意图：
 * 1. 与 @RequirePermissions('menu:ai_studio') 和 @RequireOperation('publish_content') 装饰器配合
 * 2. 从 request.user 提取用户的所有角色权限代码，检查是否包含所需权限
 * 3. super_admin 角色（permissions 含 "*"）自动通过所有权限检查
 * 4. 菜单/数据权限使用 OR 逻辑（满足任一即可），操作权限使用 AND 逻辑（必须全部满足）
 *
 * P0-04 变更（fail-closed + 拒绝无角色用户）：
 * - 无权限元数据且非 @Public 时抛 403（不再放行），防止遗漏权限声明的端点被未授权访问
 * - 已认证用户若 roleCodes 为空数组且非 super_admin，抛 403（拒绝"无角色用户"调用受保护端点）
 * - @Public 端点由 JwtAuthGuard 处理，PermissionGuard 作为后备再次检查 IS_PUBLIC_KEY 并放行
 *
 * P0-05 变更：
 * - 优先从 user.permissions 读取（由 JwtStrategy.validate 注入，基于 role.code 聚合）
 * - 回退到 user.userRoles -> role.permissions 解析（兼容 UserEntity 直传路径）
 * - 不再依赖 role.name 字段
 *
 * 来源：NestJS RBAC 最佳实践 https://docs.nestjs.com/security/authorization
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  private readonly logger = new Logger(PermissionGuard.name);

  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    // P0-04.4: @Public 端点直接放行（与 JwtAuthGuard 一致的后备检查）
    if (this.isPublicRoute(context)) {
      return true;
    }

    // 检查菜单/数据权限（OR 逻辑）
    const requiredPermissions = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    // 检查操作权限（AND 逻辑）
    const requiredOperations = this.reflector.getAllAndOverride<string[]>(OPERATION_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    // 检查 @Roles 装饰器元数据
    // 2026-08-22 根因修复：RolesGuard 并未全局注册（app.module 仅注册
    // Throttler/JwtAuth/Permission 三个 APP_GUARD），此前本 Guard 将裸 @Roles
    // 视为"已有授权元数据"直接放行，导致回收站等控制器形同无守卫。
    // 现在 @Roles 在此处内联强制校验角色归属。
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    // P0-04.4: fail-closed — 无权限元数据且非 @Public 时拒绝请求
    // 设计意图：防止开发者遗漏权限声明，导致未授权访问
    if ((!requiredPermissions || requiredPermissions.length === 0) &&
        (!requiredOperations || requiredOperations.length === 0) &&
        (!requiredRoles || requiredRoles.length === 0)) {
      const route = this.describeRoute(context);
      this.logger.warn(`missing permission metadata on ${route}`);
      throw new ForbiddenException(`missing permission metadata on ${route}`);
    }

    const { user } = context.switchToHttp().getRequest();
    if (!user) {
      // JwtAuthGuard 应已先拦截未认证请求；此处防御性检查
      throw new ForbiddenException('用户未认证，无法验证权限');
    }

    // P0-04.3: 拒绝"无角色用户"调用受保护端点
    // 设计意图：无角色用户不应访问任何受权限保护的资源（防止越权）
    // super_admin 通过 '*' 通配符短路（下方 extractUserPermissions 返回 ['*']）
    const userRoleCodes = this.extractRoleCodes(user);
    const userPermissions = this.extractUserPermissions(user);

    if (userPermissions.length === 0 && !userRoleCodes.includes('super_admin')) {
      this.logger.warn(
        `权限拒绝: 用户 ${this.identifyUser(user)} 无角色分配，禁止访问受保护端点`,
      );
      throw new ForbiddenException('user has no roles assigned');
    }

    // super_admin 拥有全部权限
    if (userPermissions.includes('*')) {
      return true;
    }

    // 2026-08-22：内联执行 @Roles 角色校验（根因修复回收站 RBAC 旁路）
    // super_admin 已在上方通配短路；此处要求用户实际拥有任一所需角色
    if (requiredRoles && requiredRoles.length > 0) {
      const hasRequiredRole = requiredRoles.some((r) => userRoleCodes.includes(r));
      if (!hasRequiredRole) {
        this.logger.warn(
          `角色拒绝: 用户 ${this.identifyUser(user)} 缺少角色 ${requiredRoles.join(', ')}`,
        );
        throw new ForbiddenException(`缺少所需角色: ${requiredRoles.join(', ')}`);
      }
    }

    // 菜单/数据权限检查（OR 逻辑：满足任一即可）
    if (requiredPermissions && requiredPermissions.length > 0) {
      const hasAnyPermission = requiredPermissions.some((p) => userPermissions.includes(p));
      if (!hasAnyPermission) {
        this.logger.warn(
          `权限拒绝: 用户 ${this.identifyUser(user)} 缺少权限 ${requiredPermissions.join(', ')}`,
        );
        throw new ForbiddenException(`缺少所需权限: ${requiredPermissions.join(', ')}`);
      }
    }

    // 操作权限检查（AND 逻辑：必须全部满足）
    if (requiredOperations && requiredOperations.length > 0) {
      const hasAllOperations = requiredOperations.every((op) => userPermissions.includes(op));
      if (!hasAllOperations) {
        const missing = requiredOperations.filter((op) => !userPermissions.includes(op));
        this.logger.warn(
          `操作权限拒绝: 用户 ${this.identifyUser(user)} 缺少操作权限 ${missing.join(', ')}`,
        );
        throw new ForbiddenException(`缺少操作权限: ${missing.join(', ')}`);
      }
    }

    return true;
  }

  /**
   * 检查路由是否标记为 @Public — P0-04.4 fail-closed 的前置放行条件。
   *
   * 设计意图：JwtAuthGuard 已检查 IS_PUBLIC_KEY 并放行，PermissionGuard 作为后备再次检查，
   * 确保 @Public 端点不会被 fail-closed 逻辑误拦。
   */
  private isPublicRoute(context: ExecutionContext): boolean {
    return Boolean(
      this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
        context.getHandler(),
        context.getClass(),
      ]),
    );
  }

  /**
   * 描述路由信息用于日志 — P0-04.4 fail-closed 时定位遗漏权限声明的端点。
   */
  private describeRoute(context: ExecutionContext): string {
    const handler = context.getHandler();
    const controller = context.getClass();
    const controllerName = controller?.name ?? 'UnknownController';
    const methodName = handler?.name ?? 'unknown';
    return `${controllerName}.${methodName}`;
  }

  /**
   * 提取用户标识用于日志 — P0-05 兼容多种 user 对象格式。
   */
  private identifyUser(user: Record<string, unknown>): string {
    const username = user.username;
    const id = user.id;
    if (typeof username === 'string' && username) {
      return username;
    }
    if (typeof id === 'string') {
      return id;
    }
    return 'unknown';
  }

  /**
   * 提取用户角色 code 数组 — P0-04.3 用于检测"无角色用户"。
   *
   * 优先读取 AuthenticatedUser.roleCodes（由 JwtStrategy 注入），
   * 回退到 UserEntity.userRoles -> role.code 解析。
   */
  private extractRoleCodes(user: UserEntity | Record<string, unknown>): string[] {
    const directCodes = (user as { roleCodes?: unknown }).roleCodes;
    if (Array.isArray(directCodes)) {
      return directCodes.filter((c): c is string => typeof c === 'string');
    }

    const userRoles = (user as UserEntity).userRoles;
    if (Array.isArray(userRoles)) {
      return userRoles
        .map((ur: { role?: { code?: string } }) => ur.role?.code)
        .filter((c: string | undefined): c is string => !!c);
    }

    return [];
  }

  /**
   * 从用户对象中提取所有权限代码 — P0-05 优先使用 user.permissions。
   *
   * 支持三种 user 格式：
   * - AuthenticatedUser（含 permissions: string[]，由 JwtStrategy 注入）— 优先
   * - UserEntity（含 userRoles: UserRoleEntity[]，每个 userRole.role.permissions 为权限代码数组）
   * - 简化对象（含 roleCodes 但无 permissions）— 此时无法提取权限，返回空数组
   */
  private extractUserPermissions(user: UserEntity | Record<string, unknown>): string[] {
    const permissionsSet = new Set<string>();

    // 优先路径：AuthenticatedUser.permissions（由 JwtStrategy 注入）
    const directPermissions = (user as { permissions?: unknown }).permissions;
    if (Array.isArray(directPermissions)) {
      for (const p of directPermissions) {
        if (typeof p === 'string') {
          permissionsSet.add(p);
        }
      }
      if (permissionsSet.size > 0) {
        return Array.from(permissionsSet);
      }
    }

    // 回退路径：UserEntity.userRoles -> role.permissions
    const userRoles = (user as UserEntity).userRoles;
    if (Array.isArray(userRoles)) {
      for (const ur of userRoles) {
        const role: RoleEntity | undefined = ur.role;
        if (role && Array.isArray(role.permissions)) {
          for (const p of role.permissions) {
            if (typeof p === 'string') {
              permissionsSet.add(p);
            }
          }
        }
      }
    }

    return Array.from(permissionsSet);
  }
}
