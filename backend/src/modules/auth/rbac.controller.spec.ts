import { RbacController } from './rbac.controller';
import type { RoleService } from './role.service';

/**
 * RbacController(auth) 分支覆盖测试（Task 6.1.1）
 *
 * 覆盖点：query 参数 Number 转换默认值、角色分配透传 actor、权限目录 items 包装。
 */
describe('RbacController（/auth RBAC 用户与权限目录）', () => {
  let controller: RbacController;
  let roleService: Record<string, jest.Mock>;

  beforeEach(() => {
    roleService = {
      findAllUsers: jest.fn(),
      assignUserRoles: jest.fn(),
      findAllPermissions: jest.fn(),
    };
    controller = new RbacController(roleService as unknown as RoleService);
  });

  it('findAllUsers 透传 page/limit 数值', async () => {
    roleService.findAllUsers.mockResolvedValue({ items: [], total: 0 });
    await controller.findAllUsers(2, 5);
    expect(roleService.findAllUsers).toHaveBeenCalledWith(2, 5);
  });

  it('assignUserRoles 透传 dto 与操作者 id', async () => {
    roleService.assignUserRoles.mockResolvedValue({ id: 'u-1' });
    await controller.assignUserRoles('u-1', { roleIds: ['r-1'] } as never, { id: 'op-1' });
    expect(roleService.assignUserRoles).toHaveBeenCalledWith('u-1', { roleIds: ['r-1'] }, 'op-1');
  });

  it('findAllPermissions 包装为 { items }', async () => {
    roleService.findAllPermissions.mockResolvedValue([{ id: 'p-1' }]);
    await expect(controller.findAllPermissions()).resolves.toEqual({ items: [{ id: 'p-1' }] });
  });

  it('findAllUsers 无参调用 → 默认 page=1/limit=20（Task 6.1.1 默认参数分支）', async () => {
    roleService.findAllUsers.mockResolvedValue({ items: [], total: 0 });
    await controller.findAllUsers();
    expect(roleService.findAllUsers).toHaveBeenCalledWith(1, 20);
  });
});