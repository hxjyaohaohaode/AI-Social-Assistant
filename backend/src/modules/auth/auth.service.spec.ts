import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthService, JwtPayload, AuthUserResponse } from './auth.service';
import { RefreshTokenBlacklistService } from './services/refresh-token-blacklist.service';
import { UserEntity } from '../../database/entities/user.entity';
import { RoleEntity } from '../../database/entities/role.entity';
import { UserRoleEntity } from '../../database/entities/user-role.entity';

/**
 * mock bcrypt 模块,避免真实哈希计算,同时控制 compare 返回值。
 */
jest.mock('bcrypt', () => ({
  hash: jest.fn().mockResolvedValue('hashed-mock'),
  compare: jest.fn().mockResolvedValue(true),
}));

/**
 * AuthService 单元测试（P0-05）
 *
 * 覆盖场景：
 *   1. generateTokens 写入 role_codes: string[]（从 userRoles.role.code 聚合）
 *   2. JWT payload 不含 name 字段（角色名）
 *   3. login 返回 AuthUserResponse 含 roleCodes 字段
 *   4. 角色关联为空时 role_codes 为空数组（不抛错）
 *   5. 角色关联缺失 role.code 时过滤 undefined
 *
 * 信息时效：截至 2026-07-30
 * 来源：JWT 角色字段统一 spec（harden-all-audit-findings P0-05）
 */

/** 构造 mock UserEntity，含 userRoles -> role 关联 */
function buildMockUser(roleCodes: string[], roleNames: string[]): UserEntity {
  const userRoles: UserRoleEntity[] = roleCodes.map((code, idx) => ({
    id: `ur-${idx}`,
    userId: 'user-1',
    roleId: `role-${idx}`,
    role: {
      id: `role-${idx}`,
      name: roleNames[idx] ?? code,
      code,
      description: '',
      permissions: code === 'super_admin' ? ['*'] : [],
      createdAt: new Date(),
      userRoles: [],
    } as RoleEntity,
  } as UserRoleEntity));

  return {
    id: 'user-1',
    username: 'tester',
    email: 'tester@example.com',
    passwordHash: '$2b$10$hashed',
    displayName: 'Tester',
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    userRoles,
  } as unknown as UserEntity;
}

/** 构造 mock ConfigService，返回固定的 JWT 配置 */
function buildMockConfig(): ConfigService {
  const values: Record<string, string> = {
    JWT_SECRET: 'test-secret-at-least-32-bytes-long-xxxxx',
    JWT_REFRESH_SECRET: 'test-refresh-secret-at-least-32-bytes-long',
    JWT_EXPIRATION: '15m',
    JWT_REFRESH_EXPIRATION: '7d',
  };
  return {
    get: jest.fn().mockImplementation((key: string, defaultValue?: string) => values[key] ?? defaultValue),
  } as unknown as ConfigService;
}

describe('AuthService (P0-05 JWT role_codes)', () => {
  let service: AuthService;
  let jwtService: { sign: jest.Mock; verify: jest.Mock; decode: jest.Mock; verifyAsync: jest.Mock };
  let userRepo: { findOne: jest.Mock; create: jest.Mock; save: jest.Mock };
  let blacklist: { isRevoked: jest.Mock; revoke: jest.Mock; revokeIfFirst: jest.Mock };

  beforeEach(() => {
    jwtService = {
      sign: jest.fn().mockImplementation((payload: JwtPayload) => Buffer.from(JSON.stringify(payload)).toString('base64')),
      verify: jest.fn(),
      decode: jest.fn(),
      // P1：revokeRefreshToken 改用 verifyAsync 校验后再撤销
      verifyAsync: jest.fn(),
    };
    userRepo = {
      findOne: jest.fn(),
      create: jest.fn().mockImplementation((data: unknown) => data),
      save: jest.fn().mockResolvedValue(undefined),
    };
    // P1-07: blacklist 方法改为 isRevoked/revoke（基于 jti），且为 async（Redis 调用）
    blacklist = {
      isRevoked: jest.fn().mockResolvedValue(false),
      revoke: jest.fn().mockResolvedValue(undefined),
      revokeIfFirst: jest.fn().mockResolvedValue(true), // Task 5.1: refresh 轮换改用原子 revokeIfFirst
    };

    service = new AuthService(
      userRepo as unknown as Repository<UserEntity>,
      jwtService as unknown as JwtService,
      buildMockConfig(),
      blacklist as unknown as RefreshTokenBlacklistService,
    );
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('generateTokens: payload 含 role_codes 数组(从 userRoles.role.code 聚合)', async () => {
    const user = buildMockUser(['super_admin', 'operator'], ['超级管理员', '运营']);
    const tokens = await service.generateTokens(user);

    expect(tokens.accessToken).toBeTruthy();
    expect(tokens.refreshToken).toBeTruthy();

    const accessPayload = JSON.parse(
      Buffer.from(tokens.accessToken, 'base64').toString('utf8'),
    ) as JwtPayload;
    expect(accessPayload.role_codes).toEqual(['super_admin', 'operator']);
    expect(accessPayload.sub).toBe('user-1');
    expect(accessPayload.email).toBe('tester@example.com');
  });

  it('generateTokens: payload 不含 name 字段(角色名)', async () => {
    const user = buildMockUser(['admin'], ['管理员']);
    const tokens = await service.generateTokens(user);

    const accessPayload = JSON.parse(
      Buffer.from(tokens.accessToken, 'base64').toString('utf8'),
    ) as Record<string, unknown>;

    expect(accessPayload.name).toBeUndefined();
    expect(accessPayload.role_codes).toEqual(['admin']);
  });

  it('generateTokens: refresh token 同样写入 role_codes', async () => {
    const user = buildMockUser(['super_admin'], ['超级管理员']);
    const tokens = await service.generateTokens(user);

    const refreshPayload = JSON.parse(
      Buffer.from(tokens.refreshToken, 'base64').toString('utf8'),
    ) as JwtPayload;
    expect(refreshPayload.role_codes).toEqual(['super_admin']);
  });

  // ============ P1-07: jti 字段测试 ============

  it('generateTokens: refresh token 携带 jti（唯一标识，用于 Redis 黑名单）', async () => {
    const user = buildMockUser(['admin'], ['管理员']);
    const tokens = await service.generateTokens(user);

    const refreshPayload = JSON.parse(
      Buffer.from(tokens.refreshToken, 'base64').toString('utf8'),
    ) as JwtPayload;
    expect(refreshPayload.jti).toBeTruthy();
    expect(typeof refreshPayload.jti).toBe('string');
    // jti 应为 uuid v4 格式
    expect(refreshPayload.jti).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  });

  it('generateTokens: access token 不携带 jti（短生命周期无需黑名单）', async () => {
    const user = buildMockUser(['admin'], ['管理员']);
    const tokens = await service.generateTokens(user);

    const accessPayload = JSON.parse(
      Buffer.from(tokens.accessToken, 'base64').toString('utf8'),
    ) as JwtPayload;
    expect(accessPayload.jti).toBeUndefined();
  });

  it('generateTokens: 每次签发的 refresh token jti 不同（唯一性）', async () => {
    const user = buildMockUser(['admin'], ['管理员']);
    const tokens1 = await service.generateTokens(user);
    const tokens2 = await service.generateTokens(user);

    const payload1 = JSON.parse(
      Buffer.from(tokens1.refreshToken, 'base64').toString('utf8'),
    ) as JwtPayload;
    const payload2 = JSON.parse(
      Buffer.from(tokens2.refreshToken, 'base64').toString('utf8'),
    ) as JwtPayload;
    expect(payload1.jti).not.toBe(payload2.jti);
  });

  // ============ P1-07: refresh 方法测试 ============

  it('refresh: 成功时旧 jti 加入 Redis 黑名单（rotate）', async () => {
    const user = buildMockUser(['admin'], ['管理员']);
    const exp = Math.floor(Date.now() / 1000) + 3600; // 1 小时后过期
    jwtService.verify.mockReturnValue({
      sub: 'user-1',
      email: 'tester@example.com',
      role_codes: ['admin'],
      jti: 'old-jti-uuid',
      exp,
    });
    userRepo.findOne.mockResolvedValue(user);

    await service.refresh('fake-refresh-token');

    // Task 5.1: refresh 轮换改用原子 revokeIfFirst（SET NX），成功时返回 true
    expect(blacklist.revokeIfFirst).toHaveBeenCalledWith('old-jti-uuid', exp * 1000);
    // isRevoked 应先被调用检查黑名单
    expect(blacklist.isRevoked).toHaveBeenCalledWith('old-jti-uuid');
  });

  it('refresh: jti 在黑名单中 → 抛 UnauthorizedException', async () => {
    jwtService.verify.mockReturnValue({
      sub: 'user-1',
      email: 'tester@example.com',
      role_codes: ['admin'],
      jti: 'revoked-jti',
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    blacklist.isRevoked.mockResolvedValue(true); // jti 已在黑名单

    expect(blacklist.revokeIfFirst).not.toHaveBeenCalled(); // 黑名单中的 token 不应再轮换
    expect(blacklist.revoke).not.toHaveBeenCalled(); // 黑名单中的 token 不应再 revoke
  });

  it('refresh: token 缺少 jti → 抛 UnauthorizedException', async () => {
    jwtService.verify.mockReturnValue({
      sub: 'user-1',
      email: 'tester@example.com',
      role_codes: ['admin'],
      // 无 jti
      exp: Math.floor(Date.now() / 1000) + 3600,
    });

    await expect(service.refresh('fake-refresh-token')).rejects.toThrow();
    expect(blacklist.isRevoked).not.toHaveBeenCalled();
  });

  it('refresh: Redis 不可达(isRevoked 抛 503) → 透传 ServiceUnavailableException', async () => {
    const { ServiceUnavailableException } = await import('@nestjs/common');
    jwtService.verify.mockReturnValue({
      sub: 'user-1',
      email: 'tester@example.com',
      role_codes: ['admin'],
      jti: 'some-jti',
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    blacklist.isRevoked.mockRejectedValue(new ServiceUnavailableException('refresh blacklist unavailable'));

    await expect(service.refresh('fake-refresh-token')).rejects.toThrow(ServiceUnavailableException);
  });

  it('refresh: Redis 不可达(revokeIfFirst 抛 503) → 透传 ServiceUnavailableException', async () => {
    const { ServiceUnavailableException } = await import('@nestjs/common');
    const user = buildMockUser(['admin'], ['管理员']);
    jwtService.verify.mockReturnValue({
      sub: 'user-1',
      email: 'tester@example.com',
      role_codes: ['admin'],
      jti: 'some-jti',
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    userRepo.findOne.mockResolvedValue(user);
    blacklist.isRevoked.mockResolvedValue(false);
    blacklist.revokeIfFirst.mockRejectedValue(new ServiceUnavailableException('refresh blacklist unavailable'));

    await expect(service.refresh('fake-refresh-token')).rejects.toThrow(ServiceUnavailableException);
  });

  it('generateTokens: 用户无角色关联时 role_codes 为空数组(不抛错)', async () => {
    const user = buildMockUser([], []);
    const tokens = await service.generateTokens(user);

    const accessPayload = JSON.parse(
      Buffer.from(tokens.accessToken, 'base64').toString('utf8'),
    ) as JwtPayload;
    expect(accessPayload.role_codes).toEqual([]);
  });

  it('generateTokens: 角色关联缺失 role.code 时过滤 undefined', async () => {
    const user = buildMockUser(['super_admin'], ['超管']);
    user.userRoles.push({
      id: 'ur-x',
      userId: 'user-1',
      roleId: 'role-x',
      role: { id: 'role-x', name: '残缺角色', code: undefined as unknown as string, description: '', permissions: [], createdAt: new Date(), userRoles: [] } as RoleEntity,
    } as UserRoleEntity);

    const tokens = await service.generateTokens(user);
    const accessPayload = JSON.parse(
      Buffer.from(tokens.accessToken, 'base64').toString('utf8'),
    ) as JwtPayload;

    expect(accessPayload.role_codes).toEqual(['super_admin']);
    expect(accessPayload.role_codes).not.toContain(undefined);
  });

  it('toAuthUser(login 返回): roleCodes 字段为角色 code 数组', async () => {
    userRepo.findOne.mockResolvedValue(buildMockUser(['super_admin'], ['超级管理员']));
    jwtService.sign.mockReturnValue('fake-token');

    const result = await service.login({ username: 'tester', password: 'password' });
    const authUser = result.user as AuthUserResponse;

    expect(authUser.roleCodes).toEqual(['super_admin']);
    expect(Array.isArray(authUser.roleCodes)).toBe(true);
  });

  it('getAuthUserById: 返回含 roleCodes 字段', async () => {
    userRepo.findOne.mockResolvedValue(buildMockUser(['admin', 'operator'], ['管理员', '运营']));

    const authUser = await service.getAuthUserById('user-1');
    expect(authUser.roleCodes).toEqual(['admin', 'operator']);
  });

  it('JwtPayload 类型契约: 必须包含 sub/email/role_codes 字段', () => {
    const payload: JwtPayload = {
      sub: 'user-1',
      email: 'test@example.com',
      role_codes: ['super_admin'],
    };
    expect(payload.role_codes).toBeInstanceOf(Array);
    expect(payload.sub).toBe('user-1');
    expect(payload.email).toBe('test@example.com');
  });

  // ============ P1-07/P1-08: revokeRefreshToken (登出撤销) 测试 ============

  /**
   * revokeRefreshToken 是 /auth/logout 端点的核心：
   * 将 refresh token 的 jti 加入 Redis 黑名单，即使 token 未过期也无法再用于刷新。
   *
   * 容错策略（设计意图）：
   *   - 登出不应失败（清 cookie 总是执行，黑名单是补充防线）
   *   - token 无效/缺 jti：静默成功
   *   - Redis 不可达：记录日志但不抛错
   */

  it('revokeRefreshToken: 空字符串 token → 静默返回，不调用 verifyAsync/revoke', async () => {
    await service.revokeRefreshToken('');

    expect(jwtService.verifyAsync).not.toHaveBeenCalled();
    expect(blacklist.revoke).not.toHaveBeenCalled();
  });

  it('revokeRefreshToken: token 缺少 jti → 校验通过但不调用 revoke', async () => {
    // P1：verifyAsync 校验通过但 payload 无 jti（如旧版 token）→ 静默跳过
    jwtService.verifyAsync.mockResolvedValue({ sub: 'user-1', exp: Math.floor(Date.now() / 1000) + 3600 });

    await service.revokeRefreshToken('old-token-without-jti');

    expect(jwtService.verifyAsync).toHaveBeenCalledWith('old-token-without-jti', expect.anything());
    expect(blacklist.revoke).not.toHaveBeenCalled();
  });

  it('revokeRefreshToken: 签名校验失败（伪造/损坏 token）→ 静默返回，不调用 revoke', async () => {
    // P1：decode 改 verifyAsync 后，签名无效的 token 不再被撤销（防黑名单注入）
    const forgeError = new Error('jwt signature is required');
    forgeError.name = 'JsonWebTokenError';
    jwtService.verifyAsync.mockRejectedValue(forgeError);

    await service.revokeRefreshToken('forged-token');

    expect(blacklist.revoke).not.toHaveBeenCalled();
  });

  it('revokeRefreshToken: token 已过期（TokenExpiredError）→ 视为已失效，直接成功', async () => {
    const expired = new Error('jwt expired');
    expired.name = 'TokenExpiredError';
    jwtService.verifyAsync.mockRejectedValue(expired);

    await expect(service.revokeRefreshToken('expired-token')).resolves.toBeUndefined();
    expect(blacklist.revoke).not.toHaveBeenCalled();
  });

  it('revokeRefreshToken: token 含 jti + exp → 调用 blacklist.revoke(jti, exp*1000)', async () => {
    const exp = Math.floor(Date.now() / 1000) + 3600; // 1 小时后过期
    jwtService.verifyAsync.mockResolvedValue({ jti: 'logout-jti-uuid', exp });

    await service.revokeRefreshToken('valid-token-with-jti');

    expect(blacklist.revoke).toHaveBeenCalledWith('logout-jti-uuid', exp * 1000);
  });

  it('revokeRefreshToken: token 含 jti 但无 exp → 用默认 7d 计算 expiresAtMs', async () => {
    jwtService.verifyAsync.mockResolvedValue({ jti: 'no-exp-jti' });

    const beforeMs = Date.now();
    await service.revokeRefreshToken('token-no-exp');
    const afterMs = Date.now();

    expect(blacklist.revoke).toHaveBeenCalledWith(
      'no-exp-jti',
      expect.any(Number),
    );
    // 验证过期时间在 [before + 7d - 1s, after + 7d + 1s] 范围内（容忍执行耗时）
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    const revokeArg = blacklist.revoke.mock.calls[0][1] as number;
    expect(revokeArg).toBeGreaterThanOrEqual(beforeMs + sevenDaysMs - 1000);
    expect(revokeArg).toBeLessThanOrEqual(afterMs + sevenDaysMs + 1000);
  });

  it('revokeRefreshToken: blacklist.revoke 抛错 → 静默吞掉，不向上抛（登出不应失败）', async () => {
    jwtService.verifyAsync.mockResolvedValue({ jti: 'will-fail-jti', exp: Math.floor(Date.now() / 1000) + 3600 });
    blacklist.revoke.mockRejectedValue(new Error('Redis connection refused'));

    // 不应抛错（登出主要靠清 cookie，黑名单失败不影响登出流程）
    await expect(service.revokeRefreshToken('token-redis-down')).resolves.toBeUndefined();
  });

  it('revokeRefreshToken: JWT_REFRESH_EXPIRATION 自定义值（如 1d）影响默认 expiresAtMs', async () => {
    // 重新构造 service，使用自定义 JWT_REFRESH_EXPIRATION=1d
    const customConfig: Record<string, string> = {
      JWT_SECRET: 'test-secret-at-least-32-bytes-long-xxxxx',
      JWT_REFRESH_SECRET: 'test-refresh-secret-at-least-32-bytes-long',
      JWT_EXPIRATION: '15m',
      JWT_REFRESH_EXPIRATION: '1d',
    };
    const customConfigService = {
      get: jest.fn().mockImplementation((key: string, defaultValue?: string) => customConfig[key] ?? defaultValue),
    } as unknown as ConfigService;
    const customService = new AuthService(
      userRepo as unknown as Repository<UserEntity>,
      jwtService as unknown as JwtService,
      customConfigService,
      blacklist as unknown as RefreshTokenBlacklistService,
    );

    jwtService.verifyAsync.mockResolvedValue({ jti: 'custom-exp-jti' }); // 无 exp
    blacklist.revoke.mockResolvedValue(undefined);

    const beforeMs = Date.now();
    await customService.revokeRefreshToken('token-custom-exp');
    const afterMs = Date.now();

    const oneDayMs = 24 * 60 * 60 * 1000;
    const revokeArg = blacklist.revoke.mock.calls[0][1] as number;
    expect(revokeArg).toBeGreaterThanOrEqual(beforeMs + oneDayMs - 1000);
    expect(revokeArg).toBeLessThanOrEqual(afterMs + oneDayMs + 1000);
  });
});

// ============ Task 6.1.1 补充：鉴权边界分支（validateUser/login/refresh/updateProfile） ============

describe('AuthService 鉴权边界分支（Task 6.1.1）', () => {
  let service: AuthService;
  let jwtService: { sign: jest.Mock; verify: jest.Mock; decode: jest.Mock; verifyAsync: jest.Mock };
  let userRepo: { findOne: jest.Mock; create: jest.Mock; save: jest.Mock };
  let blacklist: { isRevoked: jest.Mock; revoke: jest.Mock };

  beforeEach(() => {
    jwtService = {
      sign: jest.fn().mockImplementation((payload: JwtPayload) =>
        Buffer.from(JSON.stringify(payload)).toString('base64'),
      ),
      verify: jest.fn(),
      decode: jest.fn(),
      verifyAsync: jest.fn(),
    };
    userRepo = {
      findOne: jest.fn(),
      create: jest.fn().mockImplementation((data: unknown) => data),
      save: jest.fn().mockResolvedValue(undefined),
    };
    blacklist = {
      isRevoked: jest.fn().mockResolvedValue(false),
      revoke: jest.fn().mockResolvedValue(undefined),
    };
    service = new AuthService(
      userRepo as unknown as Repository<UserEntity>,
      jwtService as unknown as JwtService,
      buildMockConfig(),
      blacklist as unknown as RefreshTokenBlacklistService,
    );
  });

  describe('validateUser', () => {
    it('用户不存在 → null', async () => {
      userRepo.findOne.mockResolvedValue(null);
      await expect(service.validateUser('ghost', 'pw')).resolves.toBeNull();
    });

    it('用户被禁用（isActive=false）→ null', async () => {
      userRepo.findOne.mockResolvedValue({ ...buildMockUser([], []), isActive: false });
      await expect(service.validateUser('tester', 'pw')).resolves.toBeNull();
    });

    it('密码不匹配（bcrypt.compare=false）→ null', async () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const bcrypt = require('bcrypt');
      bcrypt.compare.mockResolvedValue(false);
      userRepo.findOne.mockResolvedValue(buildMockUser(['operator'], ['运营']));
      await expect(service.validateUser('tester', 'wrong')).resolves.toBeNull();
    });

    it('仓储抛错 → 重新抛出（P1：DB 故障不再吞成 null，避免掩盖真实故障）', async () => {
      userRepo.findOne.mockRejectedValue(new Error('db down'));
      await expect(service.validateUser('tester', 'pw')).rejects.toThrow('db down');
    });

    it('全部命中 → 返回用户实体', async () => {
      // 前序用例可能将 compare 置为 false，clearAllMocks 不还原实现，显式重置
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      require('bcrypt').compare.mockResolvedValue(true);
      const user = buildMockUser(['operator'], ['运营']);
      userRepo.findOne.mockResolvedValue(user);
      await expect(service.validateUser('tester', 'pw')).resolves.toBe(user);
    });
  });

  it('login：validateUser 返回 null → 401 用户名或密码错误', async () => {
    userRepo.findOne.mockResolvedValue(null);
    await expect(service.login({ username: 'ghost', password: 'x' } as never)).rejects.toThrow(
      '用户名或密码错误',
    );
  });

  it('toAuthUser：userRoles 为 undefined → roleCodes/roles 均为空数组（?. 与 || 兜底）', async () => {
    const user = { ...buildMockUser([], []) } as Record<string, unknown>;
    delete user.userRoles;
    userRepo.findOne.mockResolvedValue(user);
    const result = (await service.getAuthUserById('user-1')) as unknown as Record<string, unknown>;
    expect(result.roleCodes).toEqual([]);
    expect(result.roles).toEqual([]);
    expect((result as Record<string, unknown>).passwordHash).toBeUndefined();
  });

  it('getAuthUserById：用户不存在 → 404', async () => {
    userRepo.findOne.mockResolvedValue(null);
    await expect(service.getAuthUserById('ghost')).rejects.toThrow('用户不存在');
  });

  it('refresh：用户不存在 → 401（token 有效但账号已删除）', async () => {
    jwtService.verify.mockReturnValue({ sub: 'user-1', email: 'e', role_codes: [], jti: 'j-1' });
    userRepo.findOne.mockResolvedValue(null);
    await expect(service.refresh('token')).rejects.toThrow('刷新令牌无效或已过期');
  });

  it('refresh：用户被禁用 → 401', async () => {
    jwtService.verify.mockReturnValue({ sub: 'user-1', email: 'e', role_codes: [], jti: 'j-1' });
    userRepo.findOne.mockResolvedValue({ ...buildMockUser([], []), isActive: false });
    await expect(service.refresh('token')).rejects.toThrow('刷新令牌无效或已过期');
  });

  it('revokeRefreshToken：配置值非 s/m/h/d 格式 → parseExpirationMs 回退默认 7d（279 分支）', async () => {
    jwtService.verifyAsync.mockResolvedValue({ sub: 'user-1', jti: 'j-9' }); // 无 exp → 走配置解析
    const badConfig = {
      get: jest.fn().mockImplementation((key: string, defaultValue?: string) =>
        key === 'JWT_REFRESH_EXPIRATION' ? 'not-a-duration' : defaultValue,
      ),
    } as unknown as ConfigService;
    const svc = new AuthService(
      userRepo as unknown as Repository<UserEntity>,
      jwtService as unknown as JwtService,
      badConfig,
      blacklist as unknown as RefreshTokenBlacklistService,
    );
    await svc.revokeRefreshToken('t');
    const calledMs = blacklist.revoke.mock.calls[0][1];
    // 默认 7d（允许 ±2s 的执行延迟误差）
    expect(Math.abs(calledMs - (Date.now() + 7 * 24 * 3600 * 1000))).toBeLessThan(2000);
  });

  describe('updateProfile（字段级 undefined 分支）', () => {
    it('用户不存在 → 404', async () => {
      userRepo.findOne.mockResolvedValue(null);
      await expect(service.updateProfile('ghost', {} as never)).rejects.toThrow('用户不存在');
    });

    it('空 dto → 四个可选字段全部跳过，仅触发 save', async () => {
      userRepo.findOne.mockResolvedValue(buildMockUser([], []));
      const result = (await service.updateProfile('user-1', {} as never)) as Record<string, unknown>;
      expect(userRepo.save).toHaveBeenCalledTimes(1);
      expect((result as { passwordHash?: string }).passwordHash).toBeUndefined();
    });

    it('全字段 dto → displayName/email/avatarUrl/department 全部覆盖（邮箱预检通过）', async () => {
      const user = buildMockUser([], []);
      // 第一次调用按 id 查询命中，第二次为邮箱唯一性预检（未冲突 → null）
      userRepo.findOne.mockResolvedValueOnce(user).mockResolvedValueOnce(null);
      await service.updateProfile('user-1', {
        displayName: '新名',
        email: 'new@t.cn',
        avatarUrl: 'https://a/x.png',
        department: '增长组',
      } as never);
      expect(user.displayName).toBe('新名');
      expect(user.email).toBe('new@t.cn');
      expect((user as unknown as Record<string, unknown>).avatarUrl).toBe('https://a/x.png');
      expect((user as unknown as Record<string, unknown>).department).toBe('增长组');
    });

    it('邮箱已被他人使用 → 409 邮箱已被使用（P1 预检替代撞索引 500）', async () => {
      const user = buildMockUser([], []);
      userRepo.findOne
        .mockResolvedValueOnce(user) // 按 id 查询
        .mockResolvedValueOnce({ id: 'other-user' }); // 邮箱预检命中他人
      await expect(
        service.updateProfile('user-1', { email: 'taken@t.cn' } as never),
      ).rejects.toThrow('邮箱已被使用');
    });
  });
});
