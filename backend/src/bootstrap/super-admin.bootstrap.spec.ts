import { INestApplicationContext, Logger } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { superAdminBootstrap } from './super-admin.bootstrap';
import { UserEntity } from '../database/entities/user.entity';
import { RoleEntity } from '../database/entities/role.entity';

/**
 * 集中 mock bcrypt 模块,避免真实哈希耗时,同时能断言调用参数。
 */
jest.mock('bcrypt', () => ({
  hash: jest.fn(),
}));

const STRONG_PASSWORD = 'ChangeMe_Strong_Pass_2026!';

describe('super-admin.bootstrap', () => {
  let app: { get: jest.Mock };
  let userRepo: { findOne: jest.Mock; create: jest.Mock; save: jest.Mock };
  let roleRepo: { findOne: jest.Mock };
  let originalEnv: NodeJS.ProcessEnv;
  let logSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    originalEnv = { ...process.env };
    userRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation((data: unknown) => data),
      save: jest.fn().mockResolvedValue(undefined),
    };
    roleRepo = {
      findOne: jest.fn().mockResolvedValue({ id: 'role-1', code: 'super_admin' }),
    };
    app = {
      get: jest.fn().mockImplementation((token: unknown) => {
        if (token === getRepositoryToken(UserEntity)) return userRepo;
        if (token === getRepositoryToken(RoleEntity)) return roleRepo;
        return null;
      }),
    };
    (bcrypt.hash as unknown as jest.Mock).mockResolvedValue('hashed-password-mock');
    logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  it('首次创建:超管不存在时创建,bcrypt hash cost=12,日志不含密码明文', async () => {
    process.env.NODE_ENV = 'production';
    process.env.BOOTSTRAP_SUPER_ADMIN_EMAIL = 'admin@example.com';
    process.env.BOOTSTRAP_SUPER_ADMIN_PASSWORD = STRONG_PASSWORD;

    await superAdminBootstrap(app as unknown as INestApplicationContext);

    expect(userRepo.findOne).toHaveBeenCalledWith({ where: { email: 'admin@example.com' } });
    expect(bcrypt.hash).toHaveBeenCalledWith(STRONG_PASSWORD, 12);
    expect(userRepo.save).toHaveBeenCalledTimes(1);
    const savedPayload = userRepo.save.mock.calls[0][0];
    expect(savedPayload.passwordHash).toBe('hashed-password-mock');
    expect(savedPayload.email).toBe('admin@example.com');
    expect(savedPayload.userRoles).toHaveLength(1);
    expect(savedPayload.userRoles[0].role.code).toBe('super_admin');

    const allCalls = [...logSpy.mock.calls, ...warnSpy.mock.calls, ...errorSpy.mock.calls];
    for (const callArgs of allCalls) {
      const serialized = callArgs.join(' ');
      expect(serialized).not.toContain(STRONG_PASSWORD);
    }
  });

  it('缺失变量(生产):抛错退出,不创建用户', async () => {
    process.env.NODE_ENV = 'production';
    delete process.env.BOOTSTRAP_SUPER_ADMIN_EMAIL;
    delete process.env.BOOTSTRAP_SUPER_ADMIN_PASSWORD;

    await expect(
      superAdminBootstrap(app as unknown as INestApplicationContext),
    ).rejects.toThrow(/BOOTSTRAP_SUPER_ADMIN/);

    expect(userRepo.save).not.toHaveBeenCalled();
    expect(bcrypt.hash).not.toHaveBeenCalled();
  });

  it('密码强度不足(生产):抛错退出,不创建用户', async () => {
    process.env.NODE_ENV = 'production';
    process.env.BOOTSTRAP_SUPER_ADMIN_EMAIL = 'admin@example.com';
    process.env.BOOTSTRAP_SUPER_ADMIN_PASSWORD = 'weak';

    await expect(
      superAdminBootstrap(app as unknown as INestApplicationContext),
    ).rejects.toThrow(/password/);

    expect(userRepo.save).not.toHaveBeenCalled();
    expect(bcrypt.hash).not.toHaveBeenCalled();
  });

  it('幂等跳过:超管已存在不重复创建,不修改密码', async () => {
    process.env.NODE_ENV = 'production';
    process.env.BOOTSTRAP_SUPER_ADMIN_EMAIL = 'admin@example.com';
    process.env.BOOTSTRAP_SUPER_ADMIN_PASSWORD = STRONG_PASSWORD;
    userRepo.findOne.mockResolvedValue({
      id: 'existing-user',
      email: 'admin@example.com',
    });

    await superAdminBootstrap(app as unknown as INestApplicationContext);

    expect(bcrypt.hash).not.toHaveBeenCalled();
    expect(userRepo.save).not.toHaveBeenCalled();
    const logMessages = logSpy.mock.calls.map((c: unknown[]) => c.join(' '));
    expect(logMessages.some((m) => m.includes('super admin already exists'))).toBe(true);
  });

  it('开发环境缺失变量:仅警告,不抛错,不创建', async () => {
    process.env.NODE_ENV = 'development';
    delete process.env.BOOTSTRAP_SUPER_ADMIN_EMAIL;
    delete process.env.BOOTSTRAP_SUPER_ADMIN_PASSWORD;

    await expect(
      superAdminBootstrap(app as unknown as INestApplicationContext),
    ).resolves.toBeUndefined();

    expect(userRepo.save).not.toHaveBeenCalled();
    expect(bcrypt.hash).not.toHaveBeenCalled();
    const warnMessages = warnSpy.mock.calls.map((c: unknown[]) => c.join(' '));
    expect(warnMessages.some((m) => m.includes('BOOTSTRAP_SUPER_ADMIN'))).toBe(true);
  });

  it('超管角色不存在:抛错(无论环境)', async () => {
    process.env.NODE_ENV = 'production';
    process.env.BOOTSTRAP_SUPER_ADMIN_EMAIL = 'admin@example.com';
    process.env.BOOTSTRAP_SUPER_ADMIN_PASSWORD = STRONG_PASSWORD;
    roleRepo.findOne.mockResolvedValue(null);

    await expect(
      superAdminBootstrap(app as unknown as INestApplicationContext),
    ).rejects.toThrow(/super_admin role not found/);

    expect(userRepo.save).not.toHaveBeenCalled();
  });
});
