import { BadRequestException } from '@nestjs/common';
import { LeadBatchService } from './lead-batch.service';
import { LeadScoringService } from './lead-scoring.service';
import { LeadCollectionService } from './lead-collection.service';
import { LeadEntity } from '../lead.entity';
import type { AuthenticatedUser } from '../../auth/strategies/jwt.strategy';

/**
 * Task 2.2 / H-04：线索批量操作测试
 *
 * 断言核心：
 * 1. 越权/不存在 id 不进入执行（filterOwnedIds 复合 owner 条件）且计入 failedIds
 * 2. 批量评分/分配复用既有单条服务（真实链路，非重写）
 * 3. 批量状态：无效状态 400；owner 条件原子更新 affected=0 计失败
 */
const USER_A = 'user-a';
const USER_B = 'user-b';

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

describe('LeadBatchService（Task 2.2）', () => {
  let service: LeadBatchService;
  let leadRepo: { find: jest.Mock; update: jest.Mock };
  let scoringService: { scoreLead: jest.Mock };
  let collectionService: { assignLead: jest.Mock };

  beforeEach(() => {
    leadRepo = { find: jest.fn(), update: jest.fn() };
    scoringService = { scoreLead: jest.fn() };
    collectionService = { assignLead: jest.fn() };
    service = new LeadBatchService(
      leadRepo as never,
      scoringService as unknown as LeadScoringService,
      collectionService as unknown as LeadCollectionService,
    );
  });

  describe('batchScoreByIds', () => {
    it('owner 圈定：越权 id 计失败且不触达评分服务', async () => {
      leadRepo.find.mockResolvedValue([{ id: 'l1' }] as LeadEntity[]);
      scoringService.scoreLead.mockResolvedValue({ totalScore: 80 });
      const result = await service.batchScoreByIds(['l1', 'lX'], actor(USER_A));
      expect(result).toEqual({ total: 2, scored: 1, failed: 1, failedIds: ['lX'] });
      expect(scoringService.scoreLead).toHaveBeenCalledTimes(1);
      expect(scoringService.scoreLead).toHaveBeenCalledWith('l1');
    });

    it('评分异常：单条失败计入 failedIds，其余继续（逐条汇总）', async () => {
      leadRepo.find.mockResolvedValue([{ id: 'l1' }, { id: 'l2' }] as LeadEntity[]);
      scoringService.scoreLead
        .mockRejectedValueOnce(new Error('llm down'))
        .mockResolvedValueOnce({ totalScore: 90 });
      const result = await service.batchScoreByIds(['l1', 'l2'], actor(USER_A));
      expect(result.scored).toBe(1);
      expect(result.failedIds).toEqual(['l1']);
    });
  });

  describe('batchAssign', () => {
    it('指定 userId：复用 assignLead 单条链路并透传 reason 明细', async () => {
      leadRepo.find.mockResolvedValue([{ id: 'l1' }, { id: 'l2' }] as LeadEntity[]);
      collectionService.assignLead.mockImplementation(async (id: string) => ({
        leadId: id,
        assignedTo: 'seller-1',
        reason: '手动指定分配',
      }));
      const result = await service.batchAssign(['l1', 'l2'], 'seller-1', actor(USER_A));
      expect(result.assigned).toBe(2);
      expect(result.details[0]).toEqual({ leadId: 'l1', assignedTo: 'seller-1', reason: '手动指定分配' });
      expect(collectionService.assignLead).toHaveBeenCalledWith('l1', 'seller-1');
    });

    it('userId 缺省：透传 undefined，由 assignLead 走负载均衡策略', async () => {
      leadRepo.find.mockResolvedValue([{ id: 'l1' }] as LeadEntity[]);
      collectionService.assignLead.mockResolvedValue({
        leadId: 'l1', assignedTo: 'seller-auto', reason: '按负载均衡自动分配（当前活跃线索 < 20）',
      });
      await service.batchAssign(['l1'], undefined, actor(USER_A));
      expect(collectionService.assignLead).toHaveBeenCalledWith('l1', undefined);
    });

    it('越权 ids：计失败且不触达分配服务', async () => {
      leadRepo.find.mockResolvedValue([] as LeadEntity[]);
      const result = await service.batchAssign(['lX'], 'seller-1', actor(USER_B));
      expect(result.assigned).toBe(0);
      expect(result.failedIds).toEqual(['lX']);
      expect(collectionService.assignLead).not.toHaveBeenCalled();
    });
  });

  describe('batchUpdateStatus', () => {
    it('无效状态：400 且零写操作', async () => {
      await expect(
        service.batchUpdateStatus(['l1'], 'invalid', actor(USER_A)),
      ).rejects.toThrow(BadRequestException);
      expect(leadRepo.update).not.toHaveBeenCalled();
    });

    it('owner 条件原子更新：affected=0（越权/不存在）计入 failedIds', async () => {
      leadRepo.update
        .mockResolvedValueOnce({ affected: 1 })
        .mockResolvedValueOnce({ affected: 0 });
      const result = await service.batchUpdateStatus(['l1', 'lX'], 'qualified', actor(USER_A));
      expect(result.updated).toBe(1);
      expect(result.failedIds).toEqual(['lX']);
      expect(leadRepo.update).toHaveBeenLastCalledWith(
        { id: 'lX', userId: USER_A },
        { status: 'qualified' },
      );
    });
  });

  describe('listForExport', () => {
    it('ALL 范围（管理员）无 owner 过滤；OWN 范围强制 userId', async () => {
      leadRepo.find.mockResolvedValue([]);
      await service.listForExport([], actor('admin-1', ['data:all_accounts']));
      expect(leadRepo.find.mock.calls[0][0].where).toEqual({});
      await service.listForExport([], actor(USER_A));
      expect(leadRepo.find.mock.calls[1][0].where).toEqual({ userId: USER_A });
    });
  });
});