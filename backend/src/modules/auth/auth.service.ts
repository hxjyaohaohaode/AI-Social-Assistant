import { Injectable, UnauthorizedException, NotFoundException, Logger, ServiceUnavailableException, ConflictException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import { UserEntity } from '../../database/entities/user.entity';
import { LoginDto } from './dto/login.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { ConfigService } from '@nestjs/config';
import type ms from 'ms';
// 漏洞2修复：导入 RefreshTokenBlacklistService，实现 refresh token 轮换与登出撤销
import { RefreshTokenBlacklistService } from './services/refresh-token-blacklist.service';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

/**
 * H-01: access/refresh token 有效期的唯一默认值来源。
 *
 * 设计意图（对齐意图说明）:
 *   - JWT 签发 expiresIn 与 controller 设置 cookie 的 maxAge 必须从同一常量/配置项派生，
 *     消除"cookie 2h / JWT 15m"的漂移（审计 H-01：用户 15 分钟后被强制重登，7d refresh token 形同虚设）
 *   - 导出常量供 controller.spec 断言"同源派生"一致性
 *
 * 来源: spec deep-harden-fallback-matrix Wave 2 (H-01) / Task 1.6.2
 */
export const ACCESS_TOKEN_EXPIRATION_DEFAULT = '15m';
export const REFRESH_TOKEN_EXPIRATION_DEFAULT = '7d';

/**
 * JWT Payload 类型 — P0-05 统一角色字段为 code；P1-07 新增 jti 支持黑名单。
 *
 * 设计意图：
 * 1. role_codes 是不可变角色标识数组（如 ['super_admin', 'operator']），与 RoleEntity.code 对齐
 * 2. 永不写入 role.name（角色名可变，多语言场景下不稳定）
 * 3. snake_case 命名与 JWT 行业惯例一致（sub/iat/exp 也是 snake_case）
 * 4. jti（JWT ID）仅写入 refresh token，用于 Redis 黑名单撤销（RFC 7519 §4.1.7）
 *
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
 * 认证接口返回的用户信息类型。
 *
 * P0-05 变更：新增 roleCodes 字段（角色 code 数组），保留 roles 字段以向后兼容。
 * 后续 P1-08 会移除 roles 字段，前端 access.ts 全面切换到 roleCodes。
 */
export interface AuthUserResponse {
  id: string;
  username: string;
  email: string;
  displayName?: string;
  avatarUrl?: string;
  department?: string;
  /** 角色 code 数组（不可变标识，与 JWT role_codes 一致） */
  roleCodes: string[];
  /** @deprecated P0-05 起改用 roleCodes；P1-08 将移除 */
  roles: string[];
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  /**
   * 哑 bcrypt 哈希（P1 用户枚举防护）：预生成的合法 bcrypt 摘要（cost 12，
   * 明文为一次性随机串，无对应真实用户），供 validateUser 在"用户不存在"路径
   * 执行等价成本的 bcrypt.compare（结果恒为 false），抹平与"密码错误"路径的响应时间差。
   * 采用源码内嵌常量而非运行时 hashSync：避免进程启动阻塞，且兼容测试环境的 bcrypt mock。
   */
  private static readonly DUMMY_BCRYPT_HASH =
    '$2b$12$1.U6hJQ7TJTQcLMYmhuxT.SS8frSuTzsInnMgsT9m9c4uwIq/4rCG';

  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    // 漏洞2修复：注入黑名单服务，实现 refresh token 轮换与登出撤销
    private readonly refreshTokenBlacklist: RefreshTokenBlacklistService,
  ) { }

  async login(dto: LoginDto): Promise<{ user: AuthUserResponse; tokens: TokenPair }> {
    const user = await this.validateUser(dto.username, dto.password);
    if (!user) {
      throw new UnauthorizedException('用户名或密码错误');
    }
    const tokens = await this.generateTokens(user);
    // P2 类型一致性修复：将 roles 从 RoleEntity[] 映射为 string[]，与前端 UserInfo 契约一致
    return { user: this.toAuthUser(user), tokens };
  }

  /**
   * 将 UserEntity 转换为前端可用的 AuthUserResponse。
   *
   * P0-05 变更：从 userRoles 中聚合 role.code（而非 role.name），与 JWT payload 字段一致。
   * 保留 roles 字段（role.name 数组）以向后兼容，P1-08 将移除。
   * 此方法同时剥离 passwordHash，防止敏感字段泄露给前端。
   */
  private toAuthUser(user: UserEntity): AuthUserResponse {
    const { passwordHash, userRoles, ...rest } = user;
    const roleCodes = userRoles?.map((ur) => ur.role?.code).filter((c): c is string => !!c) || [];
    const roleNames = userRoles?.map((ur) => ur.role?.name).filter((n): n is string => !!n) || [];
    return {
      ...rest,
      roleCodes,
      roles: roleNames,
    };
  }

  /**
   * 根据 ID 获取用户的 AuthUserResponse 格式（用于 getProfile 等端点）。
   */
  async getAuthUserById(userId: string): Promise<AuthUserResponse> {
    const user = await this.userRepo.findOne({
      where: { id: userId },
      relations: ['userRoles', 'userRoles.role'],
    });
    if (!user) {
      throw new NotFoundException('用户不存在');
    }
    return this.toAuthUser(user);
  }

  /**
   * 刷新令牌 — P1-07 改为基于 jti 的 Redis 黑名单校验。
   *
   * 安全策略：
   *   1. JWT 签名与过期校验：verify 自动校验签名完整性 + exp 过期时间，并提取 jti
   *   2. jti 黑名单检查（Redis）：若 jti 已被撤销（登出或已刷新过），拒绝刷新
   *   3. 用户状态校验：用户被禁用或删除后无法刷新
   *   4. 轮换机制：旧 refresh token 的 jti 立即加入 Redis 黑名单（TTL = 剩余有效期），
   *      签发携带新 jti 的全新 token 对
   *      设计意图：即使旧 refresh token 被盗，攻击者最多可用一次（用于刷新），
   *      被盗 token 在合法用户刷新后立即失效
   *   5. fail-closed：Redis 不可达时 isRevoked/revoke 抛 ServiceUnavailableException(503)，
   *      此异常在 catch 中被单独 rethrow，不被吞为 401（避免黑名单失效后旧 token 复活）
   *
   * 来源：OWASP JWT Cheat Sheet — "Token Rotation" 章节
   * https://cheatsheetseries.owasp.org/cheatsheets/JSON_Web_Token_for_Java_Cheat_Sheet.html
   *
   * H-01 变更：返回值附带 user（AuthUserResponse）。
   * 设计意图：refresh 端点响应体不再返回 token 字符串（token 仅通过 Set-Cookie 下发），
   * 改为返回用户信息，前端刷新成功后可同步本地用户状态，无需再发 /auth/profile 请求。
   */
  async refresh(refreshToken: string): Promise<{ user: AuthUserResponse; tokens: TokenPair }> {
    try {
      // 步骤1：JWT 签名 + 过期时间校验，提取 payload（含 jti）
      // P1-06: 移除默认空字符串回退,避免空密钥验证 refresh token
      const payload = this.jwtService.verify<JwtPayload & { exp?: number; iat?: number }>(refreshToken, {
        secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
      });

      // 步骤2：jti 校验 — 缺少 jti 的 refresh token 视为非法（P1-07 起所有 refresh token 必须携带 jti）
      if (!payload.jti) {
        this.logger.warn('刷新令牌缺少 jti 声明，拒绝刷新');
        throw new UnauthorizedException('刷新令牌无效或已过期');
      }

      // 步骤3：jti 黑名单检查（Redis）— 可能抛 ServiceUnavailableException(503)
      const isRevoked = await this.refreshTokenBlacklist.isRevoked(payload.jti);
      if (isRevoked) {
        this.logger.warn(`刷新令牌 jti=${payload.jti} 已在黑名单中（已撤销），拒绝刷新`);
        throw new UnauthorizedException('刷新令牌已失效，请重新登录');
      }

      // 步骤4：用户状态校验（用户被禁用或删除后无法刷新）
      const user = await this.userRepo.findOne({
        where: { id: payload.sub },
        relations: ['userRoles', 'userRoles.role'],
      });
      if (!user || !user.isActive) {
        throw new UnauthorizedException('用户不存在或已禁用');
      }

      // 步骤5：轮换机制 — 原子抢占旧 jti（SET NX，Task 5.1 竞态修复）：并发同 jti 请求仅首次成功
      // 过期时间优先使用 JWT exp 声明（秒级时间戳），回退到配置的默认过期时间
      const expiresAtMs = payload.exp
        ? payload.exp * 1000
        : Date.now() + this.getRefreshTokenExpirationMs();
      const isFirstUse = await this.refreshTokenBlacklist.revokeIfFirst(payload.jti, expiresAtMs);
      if (!isFirstUse) {
        // 并发竞态败者：另一请求已用同一 jti 完成轮换。轮换语义要求每 jti 至多消费一次，
        // 必须拒绝（否则同一 refresh token 可同时换出多对新 token，防御目标失效）
        this.logger.warn(`刷新令牌 jti=${payload.jti} 已被并发请求轮换，拒绝本次刷新`);
        throw new UnauthorizedException('刷新令牌已失效，请重新登录');
      }

      // 步骤6：签发全新的 token 对（access + refresh 均重新生成，refresh 携带新 jti）
      // H-01: 附带 user 信息，controller 响应体仅返回 { user }，token 走 Set-Cookie
      const tokens = await this.generateTokens(user);
      return { user: this.toAuthUser(user), tokens };
    } catch (error) {
      // fail-closed：ServiceUnavailableException（Redis 不可达）单独 rethrow，不被吞为 401
      // 设计意图：Redis 不可达时拒绝所有 refresh（503），而非放行（401 会被视为正常 token 失效）
      if (error instanceof ServiceUnavailableException) {
        throw error;
      }
      // verify 失败包括：签名无效、token 过期、token 格式错误、jti 缺失、用户不存在
      // 统一返回"刷新令牌无效或已过期"，不暴露具体失败原因（防信息泄露）
      this.logger.warn(`刷新令牌失败: ${(error as Error).message}`);
      throw new UnauthorizedException('刷新令牌无效或已过期');
    }
  }

  /**
   * 撤销 refresh token — P1-07 改为基于 jti 的 Redis 黑名单撤销。
   *
   * 设计意图：用户主动登出时，将当前 refresh token 的 jti 加入 Redis 黑名单，
   * 即使 token 未过期也无法再用于刷新 access token。
   *
   * P1 修复（decode → verifyAsync）：
   *   原实现使用 jwtService.decode 仅做 base64 解码、不校验签名，攻击者可伪造
   *   任意 payload（含任意 jti/exp）调用登出接口，向黑名单写入垃圾条目（Redis 注入）。
   *   现改为 verifyAsync 完成签名 + exp 校验后再撤销：
   *   - TokenExpiredError：token 已自然失效，无需入黑名单，直接视为成功
   *   - 其他校验失败（签名无效/格式错误）：记录警告并静默返回（登出不应失败）
   *
   * 容错策略：
   *   - Redis 不可达：记录 error 日志但不抛错（登出主要靠清 cookie，黑名单是补充防线）
   *
   * @param refreshToken 待撤销的 refresh token
   */
  async revokeRefreshToken(refreshToken: string): Promise<void> {
    if (!refreshToken) {
      return;
    }

    let payload: JwtPayload | null = null;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(refreshToken, {
        secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
      });
    } catch (error) {
      const errName = (error as Error)?.name ?? '';
      if (errName === 'TokenExpiredError') {
        // 已过期的 token 无法再用于刷新，无需加入黑名单，直接成功
        this.logger.debug('撤销 refresh token 跳过：token 已过期（自然失效）');
        return;
      }
      // 签名无效 / token 格式错误：不撤销任何东西，防止伪造 payload 污染黑名单
      this.logger.warn(`撤销 refresh token 跳过：token 校验失败(${errName})，可能是伪造或损坏的 token`);
      return;
    }

    try {
      if (!payload?.jti) {
        // 缺少 jti 的 token（如 P1-07 之前签发的旧 token）无法加入黑名单，静默跳过
        this.logger.warn('撤销 refresh token 跳过：token 缺少 jti 声明（可能是旧版 token）');
        return;
      }
      const expiresAtMs = this.extractExpMs(payload);
      // 将 jti 加入 Redis 黑名单（TTL = 剩余有效期）
      await this.refreshTokenBlacklist.revoke(payload.jti, expiresAtMs);
      this.logger.debug(`Refresh token 已撤销，jti: ${payload.jti}，过期时间: ${new Date(expiresAtMs).toISOString()}`);
    } catch (error) {
      // 登出接口不应失败，仅记录日志（含 Redis 不可达场景）
      this.logger.warn(`撤销 refresh token 失败（不影响登出）: ${(error as Error).message}`);
    }
  }

  /** 从已验证的 payload 提取过期时间戳（ms），缺省回退到配置的刷新有效期 */
  private extractExpMs(payload: JwtPayload & { exp?: number }): number {
    return payload.exp
      ? payload.exp * 1000
      : Date.now() + this.getRefreshTokenExpirationMs();
  }

  /**
   * H-01: access token 有效期（毫秒）— cookie maxAge 与 JWT exp 的同源派生点。
   *
   * 设计意图（对齐意图说明）:
   *   - generateTokens 签发 access JWT 用 JWT_EXPIRATION（默认 ACCESS_TOKEN_EXPIRATION_DEFAULT='15m'）
   *   - auth.controller 设置 access_token cookie 的 maxAge 调用本方法：读同一配置项、走同一解析器
   *   - 两者从同一来源派生，杜绝"cookie 2h / JWT 15m"漂移（审计 H-01 根因）
   */
  getAccessTokenExpirationMs(): number {
    return this.parseExpirationMs(
      this.configService.get<string>('JWT_EXPIRATION', ACCESS_TOKEN_EXPIRATION_DEFAULT),
    );
  }

  /**
   * H-01: refresh token 有效期（毫秒）— refresh cookie maxAge（默认 7d，Path=/api/auth）的同源派生点。
   */
  getRefreshTokenExpirationMs(): number {
    return this.parseExpirationMs(
      this.configService.get<string>('JWT_REFRESH_EXPIRATION', REFRESH_TOKEN_EXPIRATION_DEFAULT),
    );
  }

  /**
   * 解析过期时间字符串为毫秒数。
   * 支持 ms 库的格式（如 '7d'、'15m'、'1h'）。
   * 设计意图：避免对 ms 库的强依赖，提供回退解析逻辑。
   */
  private parseExpirationMs(expiration: string): number {
    // 简易解析：支持数字 + 单位（s/m/h/d）格式
    const match = /^(\d+)([smhd])$/.exec(expiration);
    if (!match) {
      // 默认 7 天
      return 7 * 24 * 60 * 60 * 1000;
    }
    const value = parseInt(match[1], 10);
    const unit = match[2];
    const unitMs: Record<string, number> = {
      s: 1000,
      m: 60 * 1000,
      h: 60 * 60 * 1000,
      d: 24 * 60 * 60 * 1000,
    };
    return value * unitMs[unit];
  }

  async validateUser(username: string, password: string): Promise<UserEntity | null> {
    let user: UserEntity | null;
    try {
      user = await this.userRepo.findOne({
        where: { username },
        relations: ['userRoles', 'userRoles.role'],
      });
    } catch (error) {
      // P1 修复：DB 故障不再吞成 null（null 会被 login 映射为 401"密码错误"，
      // 掩盖真实故障并误导用户）。记录日志后重新抛出，由全局过滤器返回 500。
      this.logger.error(`验证用户失败(DB 异常): ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }

    if (!user || !user.isActive) {
      // P1 修复：区分"用户不存在/已禁用"与"密码错误"的时序侧信道。
      // 对不存在的账号也执行一次等价成本的 bcrypt 比较（结果恒为 false），
      // 使"用户不存在"与"密码错误"的响应时间一致，防止通过耗时差枚举有效用户名。
      await bcrypt.compare(password, AuthService.DUMMY_BCRYPT_HASH);
      return null;
    }

    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
    if (!isPasswordValid) {
      return null;
    }
    return user;
  }

  async updateProfile(userId: string, dto: UpdateProfileDto): Promise<Partial<UserEntity>> {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('用户不存在');
    }
    // P1 修复：更新邮箱时预检唯一性冲突，抛 409 而非撞唯一索引产生 500。
    // 仅当邮箱确实发生变化时才预检（避免无谓查询与"与自己冲突"的误判）。
    if (dto.email !== undefined && dto.email !== user.email) {
      const existing = await this.userRepo.findOne({ where: { email: dto.email } });
      if (existing) {
        throw new ConflictException('邮箱已被使用');
      }
      user.email = dto.email;
    }
    if (dto.displayName !== undefined) user.displayName = dto.displayName;
    if (dto.avatarUrl !== undefined) user.avatarUrl = dto.avatarUrl;
    if (dto.department !== undefined) user.department = dto.department;
    await this.userRepo.save(user);
    const { passwordHash, ...result } = user;
    return result;
  }

  /**
   * 签发 access/refresh token 对 — P0-05 改为写入 role_codes（而非 role.name）；
   * P1-07 为 refresh token 添加 jti（唯一标识），用于 Redis 黑名单撤销。
   *
   * 设计意图：
   * 1. role_codes 是不可变角色标识，即使角色 display name 改变也不影响 JWT 有效性
   * 2. snake_case 字段名与 JWT 行业惯例一致（sub/iat/exp）
   * 3. 不再写入 username（避免个人信息泄露到 JWT；如需 username 由数据库查询补充）
   * 4. jti 仅写入 refresh token（RFC 7519 §4.1.7），access token 短生命周期无需黑名单
   *
   * 来源：JWT 角色字段统一 spec（harden-all-audit-findings P0-05）
   *       Refresh Token Redis 黑名单 spec（harden-all-audit-findings P1-07）
   */
  async generateTokens(user: UserEntity): Promise<TokenPair> {
    const roleCodes = user.userRoles?.map((ur) => ur.role?.code).filter((c): c is string => !!c) || [];
    const basePayload: JwtPayload = {
      sub: user.id,
      email: user.email,
      role_codes: roleCodes,
    };

    // P1-06: Fail-Closed 密钥管理 — 移除默认空字符串回退
    // JWT_SECRET 由 secretsBootstrap 在启动期统一校验(必须存在且 ≥32 字节)，
    // 此处若意外读不到值，让 jwt.sign 自然抛错，绝不静默用空字符串签名
    const accessToken = this.jwtService.sign(basePayload, {
      secret: this.configService.get<string>('JWT_SECRET'),
      expiresIn: this.configService.get<string>('JWT_EXPIRATION', ACCESS_TOKEN_EXPIRATION_DEFAULT) as ms.StringValue,
    });

    // P1-07: refresh token 携带 jti（uuid v4），用于 Redis 黑名单撤销
    // 设计意图：每次签发 refresh token 生成全新 jti，rotate 时旧 jti 加入黑名单
    const refreshPayload: JwtPayload = {
      ...basePayload,
      jti: randomUUID(),
    };
    const refreshToken = this.jwtService.sign(refreshPayload, {
      secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
      expiresIn: this.configService.get<string>('JWT_REFRESH_EXPIRATION', REFRESH_TOKEN_EXPIRATION_DEFAULT) as ms.StringValue,
    });

    return { accessToken, refreshToken };
  }
}
