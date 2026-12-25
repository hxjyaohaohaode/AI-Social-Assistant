import { BadRequestException } from '@nestjs/common';
import { MatrixBatchService } from './matrix-batch.service';
import { MatrixOAuthService } from './matrix-oauth.service';
import { PlatformAccountEntity } from '../entities/platform-account.entity';
import type { AuthenticatedUser } from '../../auth/strategies/jwt.strategy';

/**
 * Task 2.2 / H-04：账号矩阵批量操作测试
 *
 * 断言核心：
 * 1. batch-status：owner（createdBy）条件原子更新，越权/不存在计 failedIds
 * 2. batch-refresh-token：先圈定 owner 范围；复用单账号刷新链路；
 *    "暂未支持"平台计失败明细而非假成功
 * 3. export：owner 过滤 + 上限保护
 */
const USER_A = 'user-a';

function actor(id: string, permissions: string[] = ['data:own_accounts']): AuthenticatedUser {
  return {
    id,
    email: `${id}@test.local`,
    roleCodes: ['operator'],
    permissions,
    userRoles: [],
    roles: ['运营'],
    username: id,
  };
}

describe('MatrixBatchService（Task 2.2）', () => {
  let service: MatrixBatchService;
  let accountRepo: { update: jest.Mock; find: jest.Mock };
  let oauthService: { refreshOAuthToken: jest.Mock };

  beforeEach(() => {
    accountRepo = { update: jest.fn(), find: jest.fn() };
    oauthService = { refreshOAuthToken: jest.fn() };
    service = new MatrixBatchService(
      accountRepo as never,
      oauthService as unknown as MatrixOAuthService,
    );
  });

  describe('batchSetStatus', () => {
    it('无效状态 400 且零写操作', async () => {
      await expect(
        service.batchSetStatus(['a1'], 'frozen', actor(USER_A)),
      ).rejects.toThrow(BadRequestException);
      expect(accountRepo.update).not.toHaveBeenCalled();
    });

    it('owner 条件原子更新：affected=0 计 failedIds（越权 404 语义）', async () => {
      accountRepo.update
        .mockResolvedValueOnce({ affected: 1 })
        .mockResolvedValueOnce({ affected: 0 });
      const result = await service.batchSetStatus(['a1', 'aX'], 'disabled', actor(USER_A));
      expect(result.updated).toBe(1);
      expect(result.failedIds).toEqual(['aX']);
      expect(accountRepo.update).toHaveBeenLastCalledWith(
        { id: 'aX', createdBy: USER_A },
        { accountStatus: 'disabled' },
      );
    });
  });

  describe('batchRefreshToken', () => {
    it('owner 圈定 + 复用单账号链路；越权账号计失败明细', async () => {
      accountRepo.find.mockResolvedValue([{ id: 'a1' }] as PlatformAccountEntity[]);
      oauthService.refreshOAuthToken.mockResolvedValue({
        accountId: 'a1', platform: 'douyin', message: '令牌刷新成功',
      });
      const result = await service.batchRefreshToken(['a1', 'aX'], actor(USER_A));
      expect(result.refreshed).toBe(1);
      expect(result.details).toEqual([{ accountId: 'aX', reason: '账号不存在或无权操作' }]);
      expect(oauthService.refreshOAuthToken).toHaveBeenCalledTimes(1);
      expect(oauthService.refreshOAuthToken).toHaveBeenCalledWith('a1');
    });

    it('不支持平台（message 含"暂未支持"）计失败，不误报成功', async () => {
      accountRepo.find.mockResolvedValue([{ id: 'a2' }] as PlatformAccountEntity[]);
      oauthService.refreshOAuthToken.mockResolvedValue({
        accountId: 'a2', platform: 'xiaohongshu', message: 'xiaohongshu 令牌刷新暂未支持',
      });
      const result = await service.batchRefreshToken(['a2'], actor(USER_A));
      expect(result.refreshed).toBe(0);
      expect(result.details[0].reason).toContain('暂未支持');
    });

    it('单账号刷新抛错：计入明细，其余继续（逐条汇总）', async () => {
      accountRepo.find.mockResolvedValue([{ id: 'a1' }, { id: 'a2' }] as PlatformAccountEntity[]);
      oauthService.refreshOAuthToken
        .mockRejectedValueOnce(new Error('network'))
        .mockResolvedValueOnce({ accountId: 'a2', message: '令牌刷新成功' });
      const result = await service.batchRefreshToken(['a1', 'a2'], actor(USER_A));
      expect(result.refreshed).toBe(1);
      expect(result.failed).toBe(1);
      expect(result.details[0]).toEqual({ accountId: 'a1', reason: 'network' });
    });
  });

  describe('listForExport', () => {
    it('OWN 范围强制 createdBy；ids 为空导出全部可见 + 上限 5000', async () => {
      accountRepo.find.mockResolvedValue([]);
      await service.listForExport([], actor(USER_A));
      const arg = accountRepo.find.mock.calls[0][0];
      expect(arg.where).toEqual({ createdBy: USER_A });
      expect(arg.take).toBeLessThanOrEqual(5000);
    });
  });
});