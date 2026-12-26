import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { AuthService, ACCESS_TOKEN_EXPIRATION_DEFAULT, REFRESH_TOKEN_EXPIRATION_DEFAULT } from './auth.service';
import { AuthController } from './auth.controller';
import { RefreshTokenBlacklistService } from './services/refresh-token-blacklist.service';
import { UserEntity } from '../../database/entities/user.entity';
import { LoginDto } from './dto/login.dto';

/**
 * AuthController 单元测试（H-01 / Task 1.6）
 *
 * 覆盖场景：
 *   1. cookie maxAge 与 JWT exp 同源派生一致性（默认 15m；自定义 20m 同步漂移）
 *   2. refresh 响应体零 token 字符串（JSON 序列化后不含 accessToken/refresh_token/JWT 头 eyJ）
 *   3. login/logout 响应体零 token 字符串（P1-08 复核）
 *
 * 设计意图：使用真实 AuthService（仅 mock repo/jwt/blacklist/config 依赖），
 * 使"controller 设 cookie maxAge"与"service 签发 JWT expiresIn"两条链路在测试中
 * 真正共享同一个 ConfigService 实例——只有这样才能断言"同源派生"而非"两边恰好相等"。
 *
 * 信息时效：截至 2026-08-14
 * 来源: spec deep-harden-fallback-matrix Wave 2 (H-01) / Task 1.6.2、1.6.3
 */

/** mock bcrypt 模块（validateUser 内部调用 compare），避免真实哈希计算 */
jest.mock('bcrypt', () => ({
  hash: jest.fn().mockResolvedValue('hashed-mock'),
  compare: jest.fn().mockResolvedValue(true),
}));

const MOCK_ACCESS_TOKEN = 'mock-access-token-value';
const MOCK_REFRESH_TOKEN = 'mock-refresh-token-value';

function buildMockUser(): UserEntity {
  return {
    id: 'user-1',
    username: 'tester',
    email: 'tester@example.com',
    passwordHash: '$2b$10$hashed',
    displayName: 'Tester',
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    userRoles: [],
  } as unknown as UserEntity;
}

/** 构建 mock ConfigService 的配置值（可注入自定义 JWT_EXPIRATION 覆盖值） */
function buildConfigValues(overrides?: Record<string, string>): Record<string, string> {
  return {
    NODE_ENV: 'test',
    JWT_SECRET: 'test-secret-at-least-32-bytes-long-xxxxx',
    JWT_REFRESH_SECRET: 'test-refresh-secret-at-least-32-bytes-long',
    ...overrides,
  };
}

/** 构建含真实 AuthService 的测试上下文（config 注入使 cookie 与 JWT 签发共享同一配置源） */
async function buildContext(values: Record<string, string>) {
  const moduleRef = await Test.createTestingModule({
    controllers: [AuthController],
    providers: [
      AuthService,
      {
        provide: JwtService,
        useValue: {
          // 按 payload 是否含 jti 区分 access/refresh（与真实签发逻辑一致：仅 refresh 携带 jti）
          sign: jest.fn().mockImplementation((payload: { jti?: string }) =>
            payload.jti ? MOCK_REFRESH_TOKEN : MOCK_ACCESS_TOKEN,
          ),
          verify: jest.fn(),
          decode: jest.fn(),
        },
      },
      {
        provide: ConfigService,
        useValue: {
          get: jest.fn().mockImplementation((key: string, defaultValue?: string) => values[key] ?? defaultValue),
        },
      },
      { provide: getRepositoryToken(UserEntity), useValue: { findOne: jest.fn() } },
      {
        provide: RefreshTokenBlacklistService,
        // revokeIfFirst：Task 5.1 轮换竞态修复后 refresh 步骤 5 改走 SET NX 原子抢占，mock 须同步提供
        useValue: {
          isRevoked: jest.fn().mockResolvedValue(false),
          revoke: jest.fn().mockResolvedValue(undefined),
          revokeIfFirst: jest.fn().mockResolvedValue(true),
        },
      },
    ],
  }).compile();

  return {
    controller: moduleRef.get<AuthController>(AuthController),
    service: moduleRef.get<AuthService>(AuthService),
    jwtService: moduleRef.get<JwtService>(JwtService),
    userRepo: moduleRef.get<Repository<UserEntity>>(getRepositoryToken(UserEntity)) as unknown as { findOne: jest.Mock },
    blacklist: moduleRef.get<RefreshTokenBlacklistService>(RefreshTokenBlacklistService) as unknown as {
      isRevoked: jest.Mock;
      revoke: jest.Mock;
      revokeIfFirst: jest.Mock;
    },
  };
}

function buildRes() {
  return { cookie: jest.fn(), clearCookie: jest.fn() } as unknown as { cookie: jest.Mock; clearCookie: jest.Mock };
}

/** 断言响应体（任意嵌套结构）序列化后不含任何 token 字符串痕迹 */
function expectBodyHasNoToken(body: unknown): void {
  const serialized = JSON.stringify(body);
  expect(serialized).not.toContain('accessToken');
  expect(serialized).not.toContain('refreshToken');
  expect(serialized).not.toContain('access_token');
  expect(serialized).not.toContain('refresh_token');
  // JWT 序列化头标志（eyJ 是 base64url 编码的 '{"' 前缀，真实 JWT 必然包含）
  expect(serialized).not.toContain('eyJ');
  expect(serialized).not.toContain(MOCK_ACCESS_TOKEN);
  expect(serialized).not.toContain(MOCK_REFRESH_TOKEN);
}

describe('AuthController (H-01 cookie 生命周期对齐 + 零 token 响应体)', () => {
  it('login: access cookie maxAge 与 JWT exp 同源派生（默认配置 → 15m）', async () => {
    const ctx = await buildContext(buildConfigValues());
    const res = buildRes();
    ctx.userRepo.findOne.mockResolvedValue(buildMockUser());

    const dto: LoginDto = { username: 'tester', password: 'whatever' };
    await ctx.controller.login(dto, res as never);

    // JWT 签发侧：expiresIn 使用同一配置默认值 ACCESS_TOKEN_EXPIRATION_DEFAULT('15m')
    const accessSignCall = (ctx.jwtService.sign as jest.Mock).mock.calls.find(
      ([payload]: Array<{ jti?: string }>) => !payload.jti,
    );
    expect(accessSignCall?.[1]).toMatchObject({ expiresIn: ACCESS_TOKEN_EXPIRATION_DEFAULT });

    // cookie 侧：maxAge 与上述 expiresIn 从同一配置项派生（15m = 900000ms）
    const accessCookieCall = res.cookie.mock.calls.find(([name]: string[]) => name === 'access_token');
    expect(accessCookieCall?.[2]).toMatchObject({ maxAge: 15 * 60 * 1000, path: '/', httpOnly: true });

    // refresh cookie：维持 7d（604800000ms）且 Path=/api/auth
    const refreshCookieCall = res.cookie.mock.calls.find(([name]: string[]) => name === 'refresh_token');
    expect(refreshCookieCall?.[2]).toMatchObject({ maxAge: 7 * 24 * 60 * 60 * 1000, path: '/api/auth', httpOnly: true });
  });

  it('login: 自定义 JWT_EXPIRATION=20m 时 cookie maxAge 同步漂移（同源可配置）', async () => {
    const ctx = await buildContext(buildConfigValues({ JWT_EXPIRATION: '20m' }));
    const res = buildRes();
    ctx.userRepo.findOne.mockResolvedValue(buildMockUser());

    await ctx.controller.login({ username: 'tester', password: 'x' } as LoginDto, res as never);

    const accessSignCall = (ctx.jwtService.sign as jest.Mock).mock.calls.find(
      ([payload]: Array<{ jti?: string }>) => !payload.jti,
    );
    expect(accessSignCall?.[1]).toMatchObject({ expiresIn: '20m' });

    const accessCookieCall = res.cookie.mock.calls.find(([name]: string[]) => name === 'access_token');
    expect(accessCookieCall?.[2]).toMatchObject({ maxAge: 20 * 60 * 1000 });
  });

  it('login: 响应体零 token 字符串（P1-08 复核）', async () => {
    const ctx = await buildContext(buildConfigValues());
    const res = buildRes();
    ctx.userRepo.findOne.mockResolvedValue(buildMockUser());

    const body = await ctx.controller.login({ username: 'tester', password: 'x' } as LoginDto, res as never);
    expectBodyHasNoToken(body);
    expect(body).toEqual({ user: expect.objectContaining({ id: 'user-1' }) });
  });

  it('refresh: cookie maxAge 同源派生（默认 15m / 7d）且响应体零 token 字符串（H-01 核心断言）', async () => {
    const ctx = await buildContext(buildConfigValues());
    const res = buildRes();
    const req = { headers: { cookie: 'refresh_token=mock-refresh-cookie-value' } };

    (ctx.jwtService.verify as jest.Mock).mockReturnValue({
      sub: 'user-1',
      email: 'tester@example.com',
      role_codes: ['admin'],
      jti: 'old-jti-uuid',
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    ctx.userRepo.findOne.mockResolvedValue(buildMockUser());

    const body = await ctx.controller.refresh(res as never, req as never);

    // token 仅经 Set-Cookie 下发（轮换后的新 token），响应体不承载
    expect(res.cookie).toHaveBeenCalledWith(
      'access_token',
      MOCK_ACCESS_TOKEN,
      expect.objectContaining({ maxAge: 15 * 60 * 1000, path: '/' }),
    );
    expect(res.cookie).toHaveBeenCalledWith(
      'refresh_token',
      MOCK_REFRESH_TOKEN,
      expect.objectContaining({ maxAge: 7 * 24 * 60 * 60 * 1000, path: '/api/auth' }),
    );

    // 旧 refresh token jti 已被原子抢占（Task 5.1 后轮换走 revokeIfFirst SET NX，不受响应体瘦身影响）
    expect(ctx.blacklist.revokeIfFirst).toHaveBeenCalledWith('old-jti-uuid', expect.any(Number));

    expectBodyHasNoToken(body);
    expect(body).toEqual({ user: expect.objectContaining({ id: 'user-1' }) });
  });

  it('refresh: cookie 缺失 refresh_token → 401 且不签发新 token', async () => {
    const ctx = await buildContext(buildConfigValues());
    const res = buildRes();
    const req = { headers: {} };

    await expect(ctx.controller.refresh(res as never, req as never)).rejects.toThrow('刷新令牌不存在');
    expect(res.cookie).not.toHaveBeenCalled();
  });

  it('refresh: 无效 refresh token → 401 且不 Set-Cookie', async () => {
    const ctx = await buildContext(buildConfigValues());
    const res = buildRes();
    const req = { headers: { cookie: 'refresh_token=mock-refresh-cookie-value' } };

    (ctx.jwtService.verify as jest.Mock).mockImplementation(() => {
      throw new Error('invalid signature');
    });

    await expect(ctx.controller.refresh(res as never, req as never)).rejects.toThrow();
    expect(res.cookie).not.toHaveBeenCalled();
  });

  it('logout: 响应体零 token 字符串（P1-08 复核）且 cookie 清除 path 与设置时一致', async () => {
    const ctx = await buildContext(buildConfigValues());
    const res = buildRes();
    const req = { headers: { cookie: 'refresh_token=mock-refresh-cookie-value' } };

    const body = await ctx.controller.logout(res as never, req as never);

    expectBodyHasNoToken(body);
    expect(res.clearCookie).toHaveBeenCalledWith('access_token', expect.objectContaining({ path: '/' }));
    expect(res.clearCookie).toHaveBeenCalledWith('refresh_token', expect.objectContaining({ path: '/api/auth' }));
  });
});

describe('H-01 常量基准（防漂移回归锚点）', () => {
  it('ACCESS_TOKEN_EXPIRATION_DEFAULT 为 15m', () => {
    expect(ACCESS_TOKEN_EXPIRATION_DEFAULT).toBe('15m');
  });

  it('REFRESH_TOKEN_EXPIRATION_DEFAULT 为 7d', () => {
    expect(REFRESH_TOKEN_EXPIRATION_DEFAULT).toBe('7d');
  });
});