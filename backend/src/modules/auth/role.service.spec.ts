import { NotFoundException, ConflictException, BadRequestException } from '@nestjs/common';
import { In, Not } from 'typeorm';
import { RoleService } from './role.service';
import { RoleEntity } from '../../database/entities/role.entity';
import type { UserEntity } from '../../database/entities/user.entity';

/**
 * RoleService 分支覆盖测试（Task 6.1.1 scoped coverage ≥80%）
 *
 * 覆盖点：角色 CRUD 守卫分支（super_admin 保护 / 冲突码 / 不存在 404 / 传参默认值）、
 * assignRoleUsers 的差集清理与已存在跳过、assignUserRoles 的角色校验、
 * toRoleResponse/toUserBrief 的空值兜底分支。
 */

function roleRow(overrides: Partial<RoleEntity> = {}): RoleEntity {
  return {
    id: 'r-1',
    name: '创作者',
    code: 'creator',
    description: null as unknown as string,
    permissions: ['content.create'],
    createdAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  } as RoleEntity;
}

describe('RoleService（RBAC 角色管理）', () => {
  let service: RoleService;
  let roleRepo: Record<string, jest.Mock>;
  let permissionRepo: Record<string, jest.Mock>;
  let userRepo: Record<string, jest.Mock>;
  let userRoleRepo: Record<string, jest.Mock>;
  let dataSource: { transaction: jest.Mock };

  beforeEach(() => {
    roleRepo = {
      find: jest.fn(),
      findOne: jest.fn(),
      create: jest.fn((x) => x),
      save: jest.fn((x) => x),
      remove: jest.fn(),
      findBy: jest.fn(),
    };
    permissionRepo = { find: jest.fn() };
    userRepo = { find: jest.fn(), findOne: jest.fn(), findBy: jest.fn(), findAndCount: jest.fn(), save: jest.fn((x) => x) };
    userRoleRepo = { count: jest.fn(), delete: jest.fn(), findOne: jest.fn(), create: jest.fn((x) => x), save: jest.fn() };
    // P1 事务化：transaction(cb) 直接以内联实体管理器执行 cb（getRepository 返回 userRoleRepo）
    dataSource = {
      transaction: jest.fn(async (cb: (em: unknown) => Promise<unknown>) =>
        cb({ getRepository: () => userRoleRepo }),
      ),
    };
    service = new RoleService(
      roleRepo as never,
      permissionRepo as never,
      userRepo as never,
      userRoleRepo as never,
      dataSource as never,
    );
  });

  describe('toRoleResponse 空值兜底（经 findAllRoles/findRoleById 间接验证）', () => {
    it('description 为 null → 空串；permissions 非数组 → []', async () => {
      roleRepo.find.mockResolvedValue([roleRow({ description: null as unknown as string, permissions: 'bad' as unknown as string[] })]);
      const result = await service.findAllRoles();
      expect(result[0].description).toBe('');
      expect(result[0].permissions).toEqual([]);
    });
  });

  describe('findRoleById', () => {
    it('角色不存在 → 404', async () => {
      roleRepo.findOne.mockResolvedValue(null);
      await expect(service.findRoleById('missing')).rejects.toThrow(NotFoundException);
    });

    it('命中 → RoleResponse', async () => {
      roleRepo.findOne.mockResolvedValue(roleRow());
      await expect(service.findRoleById('r-1')).resolves.toMatchObject({ id: 'r-1', code: 'creator' });
    });
  });

  describe('createRole', () => {
    it('编码冲突 → 409', async () => {
      roleRepo.findOne.mockResolvedValue(roleRow());
      await expect(service.createRole({ name: 'x', code: 'creator' } as never)).rejects.toThrow(ConflictException);
    });

    it('permissions 缺省 → [] 后落库', async () => {
      roleRepo.findOne.mockResolvedValue(null);
      const saved = await service.createRole({ name: '运营', code: 'operator' } as never);
      expect(saved.permissions).toEqual([]);
      expect(roleRepo.save).toHaveBeenCalledTimes(1);
    });
  });

  describe('updateRole', () => {
    it('角色不存在 → 404', async () => {
      roleRepo.findOne.mockResolvedValue(null);
      await expect(service.updateRole('missing', {} as never)).rejects.toThrow(NotFoundException);
    });

    it('super_admin 且携带 name → 400（名称保护）', async () => {
      roleRepo.findOne.mockResolvedValue(roleRow({ code: 'super_admin' }));
      await expect(service.updateRole('r-1', { name: '新名' } as never)).rejects.toThrow(BadRequestException);
    });

    it('super_admin 但不携带 name → 放行（仅改 description/permissions）', async () => {
      roleRepo.findOne.mockResolvedValue(roleRow({ code: 'super_admin' }));
      const updated = await service.updateRole('r-1', { description: 'd', permissions: ['p1'] } as never);
      expect(updated.description).toBe('d');
      expect(updated.permissions).toEqual(['p1']);
      expect(updated.name).toBe('创作者');
    });

    it('普通角色：name/description/permissions 各自 undefined 跳过、有值覆盖', async () => {
      const row = roleRow();
      roleRepo.findOne.mockResolvedValue(row);
      await service.updateRole('r-1', {} as never);
      expect(row.name).toBe('创作者');
      await service.updateRole('r-1', { name: '改名' } as never);
      expect(row.name).toBe('改名');
    });
  });

  describe('deleteRole', () => {
    it('角色不存在 → 404', async () => {
      roleRepo.findOne.mockResolvedValue(null);
      await expect(service.deleteRole('missing')).rejects.toThrow(NotFoundException);
    });

    it('super_admin → 400（不可删除）', async () => {
      roleRepo.findOne.mockResolvedValue(roleRow({ code: 'super_admin' }));
      await expect(service.deleteRole('r-1')).rejects.toThrow(BadRequestException);
      expect(roleRepo.remove).not.toHaveBeenCalled();
    });

    it('仍有用户挂载 → 400（先解除关联）', async () => {
      roleRepo.findOne.mockResolvedValue(roleRow());
      userRoleRepo.count.mockResolvedValue(3);
      await expect(service.deleteRole('r-1')).rejects.toThrow(/3 个用户/);
    });

    it('无挂载 → remove', async () => {
      roleRepo.findOne.mockResolvedValue(roleRow());
      userRoleRepo.count.mockResolvedValue(0);
      await service.deleteRole('r-1');
      expect(roleRepo.remove).toHaveBeenCalledTimes(1);
    });
  });

  describe('getRolePermissions', () => {
    it('不存在 → 404；permissions 非数组 → []', async () => {
      roleRepo.findOne.mockResolvedValue(null);
      await expect(service.getRolePermissions('missing')).rejects.toThrow(NotFoundException);
      roleRepo.findOne.mockResolvedValue(roleRow({ permissions: null as unknown as string[] }));
      await expect(service.getRolePermissions('r-1')).resolves.toEqual([]);
    });
  });

  describe('updateRolePermissions', () => {
    it('不存在 → 404；存在 → 保存并返回', async () => {
      roleRepo.findOne.mockResolvedValue(null);
      await expect(service.updateRolePermissions('missing', { permissions: [] } as never)).rejects.toThrow(NotFoundException);
      roleRepo.findOne.mockResolvedValue(roleRow());
      await expect(
        service.updateRolePermissions('r-1', { permissions: ['menu:dashboard'] } as never),
      ).resolves.toEqual(['menu:dashboard']);
    });
  });

  describe('getRoleUsers', () => {
    it('不存在 → 404；存在 → 用户简要列表（displayName 兜底 username、role 缺失过滤）', async () => {
      roleRepo.findOne.mockResolvedValue(null);
      await expect(service.getRoleUsers('missing')).rejects.toThrow(NotFoundException);
      roleRepo.findOne.mockResolvedValue(roleRow());
      userRepo.find.mockResolvedValue([
        {
          id: 'u-1',
          username: 'alice',
          email: 'a@t.cn',
          displayName: null,
          isActive: true,
          userRoles: [{ role: { name: '创作者' } }, { role: null }],
        },
      ]);
      const users = await service.getRoleUsers('r-1');
      expect(users[0]).toMatchObject({ displayName: 'alice', roles: ['创作者'] });
    });
  });

  describe('assignRoleUsers（差集清理 + 已存在跳过）', () => {
    it('角色不存在 → 404', async () => {
      roleRepo.findOne.mockResolvedValue(null);
      await expect(service.assignRoleUsers('missing', { userIds: [] } as never, 'op')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('部分用户不存在 → 404', async () => {
      roleRepo.findOne.mockResolvedValue(roleRow());
      userRepo.findBy.mockResolvedValue([{ id: 'u-1' }]);
      await expect(
        service.assignRoleUsers('r-1', { userIds: ['u-1', 'u-ghost'] } as never, 'op'),
      ).rejects.toThrow(NotFoundException);
    });

    it('已存在的关联跳过 save，缺失的补建；差集用户被清理', async () => {
      roleRepo.findOne.mockResolvedValue(roleRow());
      userRepo.findBy.mockResolvedValue([{ id: 'u-1' }, { id: 'u-2' }]);
      userRoleRepo.findOne
        .mockResolvedValueOnce({ id: 'ur-old' }) // u-1 已存在
        .mockResolvedValueOnce(null); // u-2 缺失
      await service.assignRoleUsers('r-1', { userIds: ['u-1', 'u-2'] } as never, 'op-1');
      expect(userRoleRepo.delete).toHaveBeenCalledWith({
        roleId: 'r-1',
        userId: expect.objectContaining({}) && Not(In(['u-1', 'u-2'])),
      });
      expect(userRoleRepo.save).toHaveBeenCalledTimes(1);
      expect(userRoleRepo.create).toHaveBeenCalledWith({ roleId: 'r-1', userId: 'u-2', assignedBy: 'op-1' });
    });
  });

  describe('findAllUsers', () => {
    it('透传分页并回传 total', async () => {
      userRepo.findAndCount.mockResolvedValue([[], 42]);
      const page = await service.findAllUsers(3, 10);
      expect(page.total).toBe(42);
      expect(userRepo.findAndCount).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 20, take: 10 }),
      );
    });
  });

  describe('assignUserRoles', () => {
    it('用户不存在 → 404', async () => {
      userRepo.findOne.mockResolvedValue(null);
      await expect(service.assignUserRoles('ghost', { roleIds: [] } as never, 'op')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('部分角色不存在 → 404', async () => {
      userRepo.findOne.mockResolvedValue({ id: 'u-1', userRoles: [] });
      roleRepo.findBy.mockResolvedValue([roleRow()]);
      await expect(
        service.assignUserRoles('u-1', { roleIds: ['r-1', 'r-x'] } as never, 'op'),
      ).rejects.toThrow(NotFoundException);
    });

    it('全量命中 → 以新关联覆盖保存（userRoles ?? [] 兜底不触发）', async () => {
      const user = {
        id: 'u-1',
        username: 'alice',
        email: 'a@t.cn',
        displayName: 'Alice',
        isActive: true,
        userRoles: null,
      };
      userRepo.findOne.mockResolvedValue(user);
      roleRepo.findBy.mockResolvedValue([roleRow()]);
      const result = await service.assignUserRoles('u-1', { roleIds: ['r-1'] } as never, 'op-9');
      expect(result).toMatchObject({ id: 'u-1', roles: ['创作者'] });
      expect(userRepo.save).toHaveBeenCalledTimes(1);
    });
  });

  describe('findAllPermissions', () => {
    it('按 module/type 排序返回', async () => {
      permissionRepo.find.mockResolvedValue([{ id: 'p-1' }]);
      await expect(service.findAllPermissions()).resolves.toEqual([{ id: 'p-1' }]);
      expect(permissionRepo.find).toHaveBeenCalledWith({ order: { module: 'ASC', type: 'ASC' } });
    });
  });
});
// ============ Task 6.1.1 补充：默认参数与脏数据分支 ============

describe('RoleService 默认参数与脏数据（Task 6.1.1）', () => {
  let service: RoleService;
  let roleRepo: Record<string, jest.Mock>;
  let userRepo: Record<string, jest.Mock>;

  beforeEach(() => {
    roleRepo = { find: jest.fn(), findOne: jest.fn(), create: jest.fn((x) => x), save: jest.fn((x) => x), remove: jest.fn(), findBy: jest.fn() };
    userRepo = { find: jest.fn(), findOne: jest.fn(), findBy: jest.fn(), findAndCount: jest.fn(), save: jest.fn((x) => x) };
    service = new RoleService(
      roleRepo as never,
      { find: jest.fn() } as never,
      userRepo as never,
      { count: jest.fn(), delete: jest.fn(), findOne: jest.fn(), create: jest.fn((x) => x), save: jest.fn() } as never,
      // P1 事务化新增的 DataSource 参数（本组用例不触达事务路径）
      { transaction: jest.fn(async (cb: (em: unknown) => Promise<unknown>) => cb({})) } as never,
    );
  });

  it('findAllUsers 无参调用 → 默认 page=1/limit=20（skip=0/take=20）', async () => {
    userRepo.findAndCount.mockResolvedValue([[], 0]);
    await service.findAllUsers();
    expect(userRepo.findAndCount).toHaveBeenCalledWith(expect.objectContaining({ skip: 0, take: 20 }));
  });

  it('getRolePermissions：permissions 为数字等非法值 → []（127 分支）', async () => {
    roleRepo.findOne.mockResolvedValue(roleRow({ permissions: 42 as unknown as string[] }));
    await expect(service.getRolePermissions('r-1')).resolves.toEqual([]);
  });

  it('getRoleUsers：userRoles 数组内 role 缺失 → roles 过滤后不含 undefined', async () => {
    roleRepo.findOne.mockResolvedValue(roleRow());
    userRepo.find.mockResolvedValue([
      { id: 'u-9', username: 'bob', email: 'b@t.cn', displayName: 'Bob', isActive: false, userRoles: [{ role: null }] },
    ]);
    const users = await service.getRoleUsers('r-1');
    expect(users[0]).toMatchObject({ roles: [], isActive: false });
  });
});
