import { ContentBatchService } from './content-batch.service';
import { ContentService } from '../content.service';
import { ContentEntity } from '../entities/content.entity';
import type { AuthenticatedUser } from '../../auth/strategies/jwt.strategy';

/**
 * Task 2.2 / H-04：内容批量操作测试
 *
 * 断言核心（事务语义 + owner 口径）：
 * 1. 逐条结果汇总：部分失败不影响已成功条目，failedIds 精确记录
 * 2. owner 条件随 UPDATE 原子下发：affected=0 计入 failedIds（越权 404 语义）
 * 3. 软删除复用 ContentService.remove 完整回收站链路
 */
const USER_A = 'user-a';
const USER_B = 'user-b';

function actor(id: string, permissions: string[] = ['data:own_accounts']): AuthenticatedUser {
  return {
    id,
    email: `${id}@test.local`,
    roleCodes: ['creator'],
    permissions,
    userRoles: [],
    roles: ['创作者'],
    username: id,
  };
}

describe('ContentBatchService（Task 2.2）', () => {
  let service: ContentBatchService;
  let contentService: { remove: jest.Mock };
  let contentRepo: {
    update: jest.Mock;
    delete: jest.Mock;
    findOne: jest.Mock;
    find: jest.Mock;
  };

  beforeEach(() => {
    contentService = { remove: jest.fn() };
    contentRepo = {
      update: jest.fn(),
      delete: jest.fn(),
      findOne: jest.fn(),
      find: jest.fn(),
    };
    service = new ContentBatchService(
      contentService as unknown as ContentService,
      contentRepo as never,
    );
  });

  describe('batchDelete', () => {
    it('软删除：逐条复用 remove，全部成功返回汇总', async () => {
      contentService.remove.mockResolvedValue({ success: true });
      const result = await service.batchDelete(['c1', 'c2'], actor(USER_A));
      expect(result).toEqual({ deleted: 2, failed: 0, failedIds: [] });
      expect(contentService.remove).toHaveBeenCalledTimes(2);
    });

    it('部分失败：失败条目计入 failedIds，成功条目不回滚（逐条汇总语义）', async () => {
      contentService.remove
        .mockResolvedValueOnce({ success: true })
        .mockRejectedValueOnce(new Error('db error'));
      const result = await service.batchDelete(['c1', 'c2'], actor(USER_A));
      expect(result.deleted).toBe(1);
      expect(result.failed).toBe(1);
      expect(result.failedIds).toEqual(['c2']);
    });

    it('彻底删除：owner 条件原子删除，affected=0 计入 failedIds（越权 404 语义）', async () => {
      contentRepo.delete
        .mockResolvedValueOnce({ affected: 1 })
        .mockResolvedValueOnce({ affected: 0 });
      const result = await service.batchDelete(['c1', 'c2'], actor(USER_A), true);
      expect(result.deleted).toBe(1);
      expect(result.failedIds).toEqual(['c2']);
      // OWN 范围：越权条目不产生任何写副作用
      expect(contentRepo.delete).toHaveBeenLastCalledWith({ id: 'c2', createdBy: USER_A });
    });
  });

  describe('batchTag', () => {
    it('add 模式：已有标签与新标签合并且去重', async () => {
      contentRepo.findOne.mockResolvedValue({ id: 'c1', hashtags: ['运营', '涨粉'] });
      contentRepo.update.mockResolvedValue({ affected: 1 });
      const result = await service.batchTag(['c1'], ['涨粉', '复盘'], 'add', actor(USER_A));
      expect(result.updated).toBe(1);
      expect(contentRepo.update).toHaveBeenCalledWith(
        { id: 'c1', createdBy: USER_A },
        { hashtags: ['运营', '涨粉', '复盘'] },
      );
    });

    it('replace 模式：直接覆盖，不读旧值', async () => {
      contentRepo.update.mockResolvedValue({ affected: 1 });
      await service.batchTag(['c1'], ['新标签'], 'replace', actor(USER_A));
      expect(contentRepo.findOne).not.toHaveBeenCalled();
      expect(contentRepo.update).toHaveBeenCalledWith(
        { id: 'c1', createdBy: USER_A },
        { hashtags: ['新标签'] },
      );
    });

    it('remove 模式：从已有标签中移除指定标签', async () => {
      contentRepo.findOne.mockResolvedValue({ id: 'c1', hashtags: ['运营', '涨粉', '复盘'] });
      contentRepo.update.mockResolvedValue({ affected: 1 });
      const result = await service.batchTag(['c1'], ['涨粉'], 'remove', actor(USER_A));
      expect(result.updated).toBe(1);
      expect(contentRepo.update).toHaveBeenCalledWith(
        { id: 'c1', createdBy: USER_A },
        { hashtags: ['运营', '复盘'] },
      );
    });
    it('add 模式下目标不存在（越权）：计入 failedIds 且无写副作用', async () => {
      contentRepo.findOne.mockResolvedValue(null);
      const result = await service.batchTag(['cX'], ['t'], 'add', actor(USER_B));
      expect(result).toEqual({ updated: 0, failed: 1, failedIds: ['cX'] });
      expect(contentRepo.update).not.toHaveBeenCalled();
    });
  });

  describe('listForExport', () => {
    it('ALL 范围（管理员）：无 owner 过滤；指定 ids 时带 In 条件', async () => {
      contentRepo.find.mockResolvedValue([]);
      await service.listForExport(['c1'], actor('admin-1', ['data:all_accounts']));
      const arg = contentRepo.find.mock.calls[0][0];
      expect(Object.keys(arg.where)).not.toContain('createdBy');
      expect(arg.where.id).toBeDefined();
    });

    it('OWN 范围：强制 createdBy 过滤；ids 为空导出全部可见', async () => {
      contentRepo.find.mockResolvedValue([]);
      await service.listForExport([], actor(USER_A));
      const arg = contentRepo.find.mock.calls[0][0];
      expect(arg.where).toEqual({ createdBy: USER_A });
      expect(arg.take).toBeLessThanOrEqual(5000);
    });
  });
});
// ============ Task 6.1.1 补充：hashtags 空值兜底与 ALL 范围 ============

describe('ContentBatchService 兜底分支（Task 6.1.1）', () => {
  let service: ContentBatchService;
  let contentService: { remove: jest.Mock };
  let contentRepo: { update: jest.Mock; delete: jest.Mock; findOne: jest.Mock; find: jest.Mock };

  beforeEach(() => {
    contentService = { remove: jest.fn() };
    contentRepo = { update: jest.fn(), delete: jest.fn(), findOne: jest.fn(), find: jest.fn() };
    service = new ContentBatchService(contentService as unknown as ContentService, contentRepo as never);
  });

  it('batchTag add：既有 hashtags 为 null → 与新标签合并（|| [] 兜底）', async () => {
    contentRepo.findOne.mockResolvedValue({ id: 'c1', hashtags: null });
    contentRepo.update.mockResolvedValue({ affected: 1 });
    const result = await service.batchTag(['c1'], ['新标签'], 'add', actor(USER_A));
    expect(result.updated).toBe(1);
    expect(contentRepo.update).toHaveBeenCalledWith(expect.anything(), { hashtags: ['新标签'] });
  });

  it('batchTag remove：既有 hashtags 为 null → 过滤空集不抛错', async () => {
    contentRepo.findOne.mockResolvedValue({ id: 'c1', hashtags: null });
    contentRepo.update.mockResolvedValue({ affected: 1 });
    const result = await service.batchTag(['c1'], ['x'], 'remove', actor(USER_A));
    expect(result.updated).toBe(1);
    expect(contentRepo.update).toHaveBeenCalledWith(expect.anything(), { hashtags: [] });
  });

  it('batchTag ALL 范围（管理员）：ownerCriteria 仅 { id }（isAllScope 分支）', async () => {
    contentRepo.findOne.mockResolvedValue({ id: 'c1', hashtags: ['a'] });
    contentRepo.update.mockResolvedValue({ affected: 1 });
    await service.batchTag(['c1'], ['b'], 'add', actor('admin-1', ['*', 'data:all_accounts']));
    expect(contentRepo.findOne).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'c1' } }));
  });
});
