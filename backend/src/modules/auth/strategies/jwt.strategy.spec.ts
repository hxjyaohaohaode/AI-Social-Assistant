import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';
import { JwtStrategy, JwtPayload } from './jwt.strategy';
import { UserEntity } from '../../../database/entities/user.entity';
import { UserRoleEntity } from '../../../database/entities/user-role.entity';

/**
 * JwtStrategy 单元测试 — H-02 JWT 角色事实源收敛（2026-08-14）
 *
 * 覆盖场景：
 *   1. DB 用户有角色 → validate 以 DB 角色为准（roleCodes/permissions/roles 聚合正确）
 *   2. DB 用户角色被全部撤销（userRoles 为空）→ roleCodes 为空数组，
 *      不回退 payload.role_codes（fail-closed，旧 token 在 @Roles-only 端点被拒直至过期）
 *   3. payload.role_codes 与 DB 不一致 → 以 DB 为唯一事实源
 *   4. userRoles 存在但 role 关联缺失（脏数据）→ 过滤为空，不回退 payload
 *   5. 用户不存在 / 被禁用 → validate 返回 null（既有处理路径回归保护）
 *
 * 下游等价性说明：RolesGuard.canActivate 对空 roleCodes 的判定为
 * `requiredRoles.some((code) => userRoleCodes.includes(code))` → false（403），
 * 因此 strategy 层断言 roleCodes=[] 即等价证明"撤销全部角色后 role-only 端点被拒"。
 *
 * 信息时效：截至 2026-08-14
 * 来源：deep-harden-fallback-matrix spec H-02 / Task 1.7
 */

/** 测试用 JWT_SECRET（P1-06 要求 >=32 字节，构造函数 fail-closed 校验） */
const TEST_JWT_SECRET = 'unit-test-jwt-secret-0123456789abcdef';

function buildConfigService(): ConfigService {
  return { get: jest.fn().mockReturnValue(TEST_JWT_SECRET) } as unknown as ConfigService;
}

function buildUserRepo(): jest.Mocked<Pick<Repository<UserEntity>, 'findOne'>> {
  return { findOne: jest.fn() };
}

/** 构造 mock 用户-角色关联（ur.role 可省略以模拟脏数据） */
function buildUserRole(role?: { code: string; name: string; permissions: string[] }): UserRoleEntity {
  return { role } as unknown as UserRoleEntity;
}

/** 构造 mock UserEntity（isActive 默认 true） */
function buildUserEntity(overrides: Partial<UserEntity> = {}): UserEntity {
  return {
    id: 'user-1',
    email: 'user@example.com',
    username: 'user1',
    isActive: true,
    userRoles: [],
    ...overrides,
  } as unknown as UserEntity;
}

function buildPayload(overrides: Partial<JwtPayload> = {}): JwtPayload {
  return {
    sub: 'user-1',
    email: 'user@example.com',
    role_codes: [],
    ...overrides,
  };
}

describe('JwtStrategy (H-02 角色事实源收敛)', () => {
  let strategy: JwtStrategy;
  let userRepo: jest.Mocked<Pick<Repository<UserEntity>, 'findOne'>>;

  beforeEach(() => {
    userRepo = buildUserRepo();
    strategy = new JwtStrategy(buildConfigService(), userRepo as unknown as Repository<UserEntity>);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  // ============ 场景 1：DB 用户有角色 → 以 DB 为准 ============

  it('DB 用户有角色 → roleCodes/permissions/roles 均从 DB 聚合', async () => {
    const dbUser = buildUserEntity({
      userRoles: [
        buildUserRole({
          code: 'operator',
          name: '运营',
          permissions: ['menu:content', 'operation:publish'],
        }),
      ],
    });
    userRepo.findOne.mockResolvedValue(dbUser);

    const result = await strategy.validate(
      buildPayload({ role_codes: ['operator'] }),
    );

    expect(result).not.toBeNull();
    expect(result?.id).toBe('user-1');
    expect(result?.email).toBe('user@example.com');
    expect(result?.roleCodes).toEqual(['operator']);
    expect(result?.permissions).toEqual(
      expect.arrayContaining(['menu:content', 'operation:publish']),
    );
    expect(result?.roles).toEqual(['运营']);
    // findOne 按 payload.sub 查询并加载角色关联
    expect(userRepo.findOne).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      relations: ['userRoles', 'userRoles.role'],
    });
  });

  // ============ 场景 2：H-02 核心 — 角色被全部撤销 ============

  it('DB 角色被全部撤销 → roleCodes 为空数组，不回退 payload.role_codes（fail-closed）', async () => {
    // 旧 JWT 签发时携带 super_admin，但 DB 中该用户角色已被全部删除
    const revokedUser = buildUserEntity({ userRoles: [] });
    userRepo.findOne.mockResolvedValue(revokedUser);

    const result = await strategy.validate(
      buildPayload({ role_codes: ['super_admin'] }),
    );

    expect(result).not.toBeNull();
    expect(result?.roleCodes).toEqual([]);
    expect(result?.permissions).toEqual([]);
    expect(result?.roles).toEqual([]);
    // 明确断言不回退：payload 中的 super_admin 不得泄漏进 roleCodes
    expect(result?.roleCodes).not.toContain('super_admin');
  });

  // ============ 场景 3：payload 与 DB 不一致 → 以 DB 为准 ============

  it('payload.role_codes 与 DB 不一致 → 以 DB 为唯一事实源', async () => {
    const dbUser = buildUserEntity({
      userRoles: [
        buildUserRole({ code: 'operator', name: '运营', permissions: ['menu:content'] }),
      ],
    });
    userRepo.findOne.mockResolvedValue(dbUser);

    const result = await strategy.validate(
      // 旧 token 声称 super_admin，DB 实际为 operator
      buildPayload({ role_codes: ['super_admin'] }),
    );

    expect(result?.roleCodes).toEqual(['operator']);
    expect(result?.roleCodes).not.toContain('super_admin');
    // permissions 同样只来自 DB 角色，不因 payload 角色提权
    expect(result?.permissions).toEqual(['menu:content']);
  });

  it('DB 角色为空且 payload.role_codes 亦为空 → roleCodes 为空数组', async () => {
    userRepo.findOne.mockResolvedValue(buildUserEntity({ userRoles: [] }));

    const result = await strategy.validate(buildPayload({ role_codes: [] }));

    expect(result?.roleCodes).toEqual([]);
  });

  // ============ 场景 4：脏数据容错（role 关联缺失）============

  it('userRoles 存在但 role 关联缺失 → 过滤为空，不回退 payload', async () => {
    const dirtyUser = buildUserEntity({
      userRoles: [buildUserRole(undefined), buildUserRole(undefined)],
    });
    userRepo.findOne.mockResolvedValue(dirtyUser);

    const result = await strategy.validate(
      buildPayload({ role_codes: ['admin'] }),
    );

    expect(result?.roleCodes).toEqual([]);
    expect(result?.roleCodes).not.toContain('admin');
  });

  // ============ 场景 5：既有处理路径回归保护（用户不存在/禁用）============

  it('用户不存在 → validate 返回 null（既有语义不变）', async () => {
    userRepo.findOne.mockResolvedValue(null);

    expect(await strategy.validate(buildPayload())).toBeNull();
  });

  it('用户被禁用（isActive=false）→ validate 返回 null（既有语义不变）', async () => {
    userRepo.findOne.mockResolvedValue(buildUserEntity({ isActive: false }));

    expect(await strategy.validate(buildPayload())).toBeNull();
  });

  // ============ 构造函数密钥校验（P1-06，顺带回归）============

  it('JWT_SECRET 缺失 → 构造即抛错（P1-06 fail-closed）', () => {
    const badConfig = { get: jest.fn().mockReturnValue(undefined) } as unknown as ConfigService;
    expect(() => new JwtStrategy(badConfig, userRepo as unknown as Repository<UserEntity>)).toThrow(
      /JWT_SECRET/,
    );
  });
});

// ============ Task 6.1.1 补充：cookie 提取器分支（53-62 行） ============

describe('JwtStrategy cookie 提取器（Task 6.1.1）', () => {
  let strategy: JwtStrategy;
  let userRepo: jest.Mocked<Pick<Repository<UserEntity>, 'findOne'>>;

  beforeEach(() => {
    userRepo = buildUserRepo();
    strategy = new JwtStrategy(buildConfigService(), userRepo as unknown as Repository<UserEntity>);
  });

  /** passport-jwt 将 extractor 组合存于内部 _jwtFromRequest，直接驱动以覆盖 cookie 分支 */
  function extractFrom(req: unknown): string | null {
    const extractor = (strategy as unknown as { _jwtFromRequest: (r: unknown) => string | null })._jwtFromRequest;
    return extractor(req);
  }

  it('req 无 headers / headers 无 cookie → cookie 提取器返回 null', () => {
    // passport-jwt 的 Bearer 提取器假定 req.headers 存在，空 headers 走 cookie 提取器兜底分支
    expect(extractFrom({ headers: {} })).toBeNull();
  });

  it('cookie 含 access_token（URL 编码值）→ 解码后返回', () => {
    const token = extractFrom({ headers: { cookie: 'sid=abc; access_token=eyJhbGci%20OiJIUzI1NiJ9' } });
    expect(token).toBe('eyJhbGci OiJIUzI1NiJ9');
  });

  it('cookie 不含 access_token → null（Bearer 提取器同样不命中）', () => {
    expect(extractFrom({ headers: { cookie: 'sid=abc; other=x' } })).toBeNull();
  });
});
