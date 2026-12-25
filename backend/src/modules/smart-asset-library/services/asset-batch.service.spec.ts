import { NotFoundException } from '@nestjs/common';
import { AssetBatchService } from './asset-batch.service';
import { SmartAssetService } from './smart-asset.service';
import { SmartAssetEntity } from '../entities/smart-asset.entity';

/**
 * Task 2.2 / H-04：智能素材批量操作测试
 *
 * 断言核心：
 * 1. 批量删除复用单条 remove（含回收站 + 归属校验 404→failedIds）
 * 2. 批量加聚类：cluster 不存在 404；越权 assetIds 计失败；已关联幂等
 * 3. 导出仅含本人素材（userId 复合条件）
 */
const USER_A = 'user-a';

describe('AssetBatchService（Task 2.2）', () => {
  let service: AssetBatchService;
  let smartAssetService: { remove: jest.Mock };
  let assetRepo: { find: jest.Mock };
  let clusterRepo: { findOne: jest.Mock };
  let clusterItemRepo: { findOne: jest.Mock; save: jest.Mock; create: jest.Mock };

  beforeEach(() => {
    smartAssetService = { remove: jest.fn() };
    assetRepo = { find: jest.fn() };
    clusterRepo = { findOne: jest.fn() };
    clusterItemRepo = { findOne: jest.fn(), save: jest.fn(), create: jest.fn((x) => x) };
    service = new AssetBatchService(
      smartAssetService as unknown as SmartAssetService,
      assetRepo as never,
      clusterRepo as never,
      clusterItemRepo as never,
    );
  });

  describe('batchDelete', () => {
    it('软删除复用单条链路，返回 recycleIds 供恢复', async () => {
      smartAssetService.remove.mockResolvedValue({ success: true, recycleId: 'rb-1' });
      const result = await service.batchDelete(['a1'], USER_A);
      expect(result).toEqual({ deleted: 1, failed: 0, failedIds: [], recycleIds: ['rb-1'] });
    });

    it('越权素材（remove 抛 404）计入 failedIds，无中断', async () => {
      smartAssetService.remove
        .mockResolvedValueOnce({ success: true, recycleId: 'rb-1' })
        .mockRejectedValueOnce(new NotFoundException('素材不存在或无权操作'));
      const result = await service.batchDelete(['a1', 'aX'], USER_A);
      expect(result.deleted).toBe(1);
      expect(result.failedIds).toEqual(['aX']);
    });
  });

  describe('batchAddToCluster', () => {
    it('cluster 不存在：404 且零关联写入', async () => {
      clusterRepo.findOne.mockResolvedValue(null);
      await expect(
        service.batchAddToCluster('clX', ['a1'], USER_A),
      ).rejects.toThrow(NotFoundException);
      expect(clusterItemRepo.save).not.toHaveBeenCalled();
    });

    it('越权 assetIds 计失败；本人素材写入关联（role=related）', async () => {
      clusterRepo.findOne.mockResolvedValue({ id: 'cl1' });
      assetRepo.find.mockResolvedValue([{ id: 'a1' }] as SmartAssetEntity[]);
      clusterItemRepo.findOne.mockResolvedValue(null);
      const result = await service.batchAddToCluster('cl1', ['a1', 'aX'], USER_A);
      expect(result.added).toBe(1);
      expect(result.failedIds).toEqual(['aX']);
      expect(clusterItemRepo.create).toHaveBeenCalledWith({
        clusterId: 'cl1',
        assetId: 'a1',
        role: 'related',
      });
    });

    it('已在聚类中的素材幂等跳过（不重复写入）', async () => {
      clusterRepo.findOne.mockResolvedValue({ id: 'cl1' });
      assetRepo.find.mockResolvedValue([{ id: 'a1' }] as SmartAssetEntity[]);
      clusterItemRepo.findOne.mockResolvedValue({ id: 'ci-1' });
      const result = await service.batchAddToCluster('cl1', ['a1'], USER_A);
      expect(result.added).toBe(1);
      expect(clusterItemRepo.save).not.toHaveBeenCalled();
    });
  });

  describe('listForExport', () => {
    it('强制 userId 条件；ids 传入时叠加 In 过滤', async () => {
      assetRepo.find.mockResolvedValue([]);
      await service.listForExport(['a1'], USER_A);
      const arg = assetRepo.find.mock.calls[0][0];
      expect(arg.where.userId).toBe(USER_A);
      expect(arg.where.id).toBeDefined();
      expect(arg.take).toBeLessThanOrEqual(5000);
    });
  });
});