import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../decorators/roles.decorator';

/**
 * 角色守卫 — P0-05 基于角色 code（而非 role.name）进行访问控制。
 *
 * 设计意图：
 * 1. 与 @Roles('super_admin', 'admin') 装饰器配合使用，装饰器参数为角色 code
 * 2. 从 request.user.roleCodes 提取角色 code 数组，与所需 code 比对
 * 3. roleCodes 由 JwtStrategy.validate 注入（基于 RoleEntity.code 字段，不可变标识）
 * 4. 不再比对 role.name —— 角色名可变（如"管理员"->"超级管理员"），改了名不应使 JWT 失效
 *
 * 兼容性：保留对 user.roles / user.userRoles 的回退解析，供非 JWT 路径（如测试 fixture）使用。
 * 来源：NestJS 官方授权文档 https://docs.nestjs.com/security/authorization
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }
    const { user } = context.switchToHttp().getRequest();
    if (!user) {
      return false;
    }

    const userRoleCodes = this.extractRoleCodes(user);
    return requiredRoles.some((code) => userRoleCodes.includes(code));
  }

  /**
   * 从 user 对象提取角色 code 数组 — P0-05 优先使用 roleCodes 字段。
   *
   * 支持三种 user 格式：
   * - AuthenticatedUser（含 roleCodes: string[]，由 JwtStrategy 注入）— 优先
   * - 简化对象（含 roles: string[]，旧 JWT 或测试 fixture）— 回退
   * - UserEntity（含 userRoles: UserRoleEntity[]）— 从 role.code 提取
   */
  private extractRoleCodes(user: Record<string, unknown>): string[] {
    const roleCodes = user.roleCodes;
    if (Array.isArray(roleCodes)) {
      return roleCodes.filter((c): c is string => typeof c === 'string');
    }

    const roles = user.roles;
    if (Array.isArray(roles)) {
      return roles.filter((r): r is string => typeof r === 'string');
    }

    const userRoles = user.userRoles;
    if (Array.isArray(userRoles)) {
      return userRoles
        .map((ur: { role?: { code?: string } }) => ur.role?.code)
        .filter((c: string | undefined): c is string => !!c);
    }

    return [];
  }
}
