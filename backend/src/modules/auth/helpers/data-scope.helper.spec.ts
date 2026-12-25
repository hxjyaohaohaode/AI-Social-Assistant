import { DataScopeHelper } from './data-scope.helper';
import type { UserEntity } from '../../../database/entities/user.entity';

/**
 * DataScopeHelper 分支覆盖测试（Task 6.1.1）
 *
 * 覆盖点：resolveDataScope 的 all/team/own 优先级（含 * 通配）、
 * extractUserPermissions 对畸形 userRoles 的全兜底、
 * applyDataScope 的 switch 三态与 teamUserIds 空数组降级 own。
 */

function userWithPermissions(permissions: string[] | null): UserEntity {
  return {
    id: 'u-1',
    userRoles: [{ role: { permissions } }],
  } as unknown as UserEntity;
}

describe('DataScopeHelper（数据范围解析与注入）', () => {
  let helper: DataScopeHelper;
  let qb: { andWhere: jest.Mock };

  beforeEach(() => {
    helper = new DataScopeHelper();
    qb = { andWhere: jest.fn() };
  });

  describe('resolveDataScope 优先级', () => {
    it('* 通配 → all', () => {
      expect(helper.resolveDataScope(userWithPermissions(['*']))).toBe('all');
    });

    it('data:all_accounts → all（与 team/own 并存时取最大范围）', () => {
      expect(
        helper.resolveDataScope(userWithPermissions(['data:own_accounts', 'data:all_accounts'])),
      ).toBe('all');
    });

    it('data:team_accounts → team', () => {
      expect(helper.resolveDataScope(userWithPermissions(['data:team_accounts']))).toBe('team');
    });

    it('无数据权限 → own', () => {
      expect(helper.resolveDataScope(userWithPermissions(['menu:dashboard']))).toBe('own');
    });
  });

  describe('extractUserPermissions 畸形输入兜底（经 resolveDataScope 间接验证）', () => {
    it('userRoles 非数组 → 不抛错，scope=own', () => {
      const user = { id: 'u-1', userRoles: undefined } as unknown as UserEntity;
      expect(helper.resolveDataScope(user)).toBe('own');
    });

    it('role 缺失 / permissions 非数组 / 元素非字符串 → 全部跳过', () => {
      const user = {
        id: 'u-1',
        userRoles: [
          { role: undefined },
          { role: { permissions: 'not-array' } },
          { role: { permissions: [123, null, 'data:team_accounts'] } },
        ],
      } as unknown as UserEntity;
      expect(helper.resolveDataScope(user)).toBe('team');
    });
  });

  describe('applyDataScope 三态注入', () => {
    it('all → 不追加任何过滤', () => {
      helper.applyDataScope(qb as never, 'u-1', 'all', 'e.createdBy');
      expect(qb.andWhere).not.toHaveBeenCalled();
    });

    it('own → 精确匹配当前用户', () => {
      helper.applyDataScope(qb as never, 'u-1', 'own', 'e.createdBy');
      expect(qb.andWhere).toHaveBeenCalledWith('e.createdBy = :dataScopeUserId', {
        dataScopeUserId: 'u-1',
      });
    });

    it('team + 团队列表 → IN (团队成员 + 本人)', () => {
      helper.applyDataScope(qb as never, 'u-1', 'team', 'e.createdBy', ['t-1', 't-2']);
      expect(qb.andWhere).toHaveBeenCalledWith('e.createdBy IN (:...dataScopeUserIds)', {
        dataScopeUserIds: ['t-1', 't-2', 'u-1'],
      });
    });

    it('team 但团队列表为空数组 → 降级 own', () => {
      helper.applyDataScope(qb as never, 'u-1', 'team', 'e.createdBy', []);
      expect(qb.andWhere).toHaveBeenCalledWith('e.createdBy = :dataScopeUserId', {
        dataScopeUserId: 'u-1',
      });
    });

    it('team 未提供团队列表（undefined）→ 降级 own', () => {
      helper.applyDataScope(qb as never, 'u-1', 'team', 'e.createdBy');
      expect(qb.andWhere).toHaveBeenCalledWith('e.createdBy = :dataScopeUserId', {
        dataScopeUserId: 'u-1',
      });
    });
  });
});