import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Request } from 'express';
import { UserEntity } from '../../../database/entities/user.entity';
import { UserRoleEntity } from '../../../database/entities/user-role.entity';
import { RoleEntity } from '../../../database/entities/role.entity';

/**
 * JWT Payload 类型 — P0-05 统一角色字段为 code；P1-07 新增 jti（仅 refresh token 携带）。
 *
 * 与 auth.service.ts 中的 JwtPayload 保持一致（snake_case 字段名）。
 * 来源：JWT 角色字段统一 spec（harden-all-audit-findings P0-05）
 *       Refresh Token Redis 黑名单 spec（harden-all-audit-findings P1-07）
 */
export interface JwtPayload {
  sub: string;
  email: string;
  role_codes: string[];
  /** JWT 唯一标识，仅 refresh token 携带，用于 Redis 黑名单（P1-07） */
  jti?: string;
  iat?: number;
  exp?: number;
}

/**
 * 已认证用户对象 — 由 JwtStrategy.validate 返回，注入到 request.user。
 *
 * 设计意图（P0-05）：
 * 1. roleCodes: string[] — 角色 code 数组（不可变标识），供 RolesGuard 比对
 * 2. permissions: string[] — 权限 code 数组，供 PermissionGuard 比对
 * 3. userRoles: UserRoleEntity[] — 完整用户-角色关联，供审计/日志使用
 *
 * camelCase 命名是 NestJS 约定（request.user 字段使用驼峰），
 * 与 JWT payload 的 snake_case（role_codes）通过 validate 函数转换。
 */
export interface AuthenticatedUser {
  id: string;
  email: string;
  roleCodes: string[];
  permissions: string[];
  userRoles: UserRoleEntity[];
  /** @deprecated P0-05 起改用 roleCodes；保留以向后兼容旧 Guard 逻辑 */
  roles: string[];
  /** @deprecated P0-05 起改用 roleCodes；保留以向后兼容 UserEntity 消费者 */
  username?: string;
}

function extractJwtFromCookie(req: Request): string | null {
  if (req && req.headers && req.headers.cookie) {
    const cookies = req.headers.cookie.split(';');
    for (const cookie of cookies) {
      const [name, value] = cookie.trim().split('=');
      if (name === 'access_token') {
        return decodeURIComponent(value);
      }
    }
  }
  return null;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    private readonly configService: ConfigService,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
  ) {
    // P1-06: Fail-Closed 密钥管理 — JWT_SECRET 缺失或 <32 字节即启动失败
    // 不允许任何默认值回退（如 ''），避免在生产环境用空密钥签发 JWT
    const jwtSecret = configService.get<string>('JWT_SECRET');
    if (!jwtSecret || jwtSecret.length < 32) {
      throw new Error('JWT_SECRET must be set and >=32 bytes');
    }
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        ExtractJwt.fromAuthHeaderAsBearerToken(),
        extractJwtFromCookie,
      ]),
      ignoreExpiration: false,
      secretOrKey: jwtSecret,
    });
  }

  /**
   * 校验 JWT payload 并加载用户角色权限。
   *
   * P0-05 变更：
   * - 从 payload.role_codes 读取角色 code（而非 payload.roles/name）
   * - 通过数据库加载用户角色关联，聚合 permissions 与 roleCodes
   * - 返回 AuthenticatedUser 对象（camelCase），与 JWT payload（snake_case）解耦
   *
   * 性能考量：每次请求会查询数据库一次（与原实现一致），后续 P1-07 可引入 Redis 缓存
   * role->permissions 映射以减少数据库负载。
   *
   * 容错策略：若用户不存在或被禁用，返回 null（Passport 会拒绝请求）。
   */
  async validate(payload: JwtPayload): Promise<AuthenticatedUser | null> {
    const user = await this.userRepo.findOne({
      where: { id: payload.sub },
      relations: ['userRoles', 'userRoles.role'],
    });
    if (!user || !user.isActive) {
      return null;
    }

    return this.buildAuthenticatedUser(user);
  }

  /**
   * 构建 AuthenticatedUser 对象 — 从 UserEntity 聚合 roleCodes 与 permissions。
   *
   * 设计意图：
   * 1. 从数据库加载的角色 code 聚合（数据最新，反映角色变更）
   * 2. permissions 通过 userRoles -> role.permissions 聚合，super_admin 含 '*' 通配符
   *
   * 2026-08-14 H-02：撤销全部角色后旧 JWT 不得回退 payload 角色。
   * DB 用户存在时以 DB 角色为唯一事实源（fail-closed）：数据库返回的角色为空即视为无角色，
   * 不再回退到 JWT payload.role_codes —— 否则已撤销角色的旧 token 在 @Roles-only 端点
   * 将持续有效直至 token 过期（RolesGuard 对空 roleCodes 必然拒绝，实现 fail-closed）。
   */
  private buildAuthenticatedUser(user: UserEntity): AuthenticatedUser {
    const userRoles = user.userRoles ?? [];
    const roleCodes = userRoles
      .map((ur) => ur.role?.code)
      .filter((c): c is string => !!c);

    const permissionsSet = new Set<string>();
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

    const roleNames = userRoles
      .map((ur) => ur.role?.name)
      .filter((n): n is string => !!n);

    return {
      id: user.id,
      email: user.email,
      roleCodes,
      permissions: Array.from(permissionsSet),
      userRoles,
      roles: roleNames,
      username: user.username,
    };
  }
}
