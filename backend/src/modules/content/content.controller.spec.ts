import { NotFoundException, BadRequestException } from '@nestjs/common';
import type { Response } from 'express';
import { ContentController } from './content.controller';
import type { ContentService } from './content.service';
import type { ContentAggregateService } from './services/content-aggregate.service';
import type { ContentBatchService } from './services/content-batch.service';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';

/**
 * ContentController 分支覆盖测试（Task 6.1.1）
 *
 * 覆盖点：CSV 导出的 ids 解析（空/trim/filter）、特定版本 find 未命中 404、
 * adaptContent 参数校验、batch-delete/batch-tag 空数组校验与 mode 三态、
 * createVersion 的 changeSummary 缺省值。
 */
jest.mock('../../common/utils/csv-stream.util', () => ({
  streamCsvResponse: jest.fn(),
  formatCsvDate: jest.fn((d: unknown) => String(d)),
}));

const USER = { id: 'user-a', permissions: ['data:own_accounts'] } as unknown as AuthenticatedUser;

function contentItem(overrides: Record<string, unknown> = {}) {
  return {
    id: 'c-1',
    title: 't',
    contentType: 'video',
    platform: 'douyin',
    status: 'draft',
    hashtags: ['#a'],
    publishedAt: new Date(0),
    createdAt: new Date(0),
    ...overrides,
  };
}

describe('ContentController（owner 路由层）', () => {
  let controller: ContentController;
  let contentService: Record<string, jest.Mock>;
  let aggregateService: Record<string, jest.Mock>;
  let batchService: Record<string, jest.Mock>;

  beforeEach(() => {
    contentService = {
      create: jest.fn(),
      findAll: jest.fn(),
      findById: jest.fn(),
      update: jest.fn(),
      remove: jest.fn(),
      createVersion: jest.fn(),
      getVersions: jest.fn(),
      compareVersions: jest.fn(),
      getContentStats: jest.fn(),
    };
    aggregateService = { getAggregatedDetail: jest.fn(), adaptContent: jest.fn() };
    batchService = { listForExport: jest.fn(), batchDelete: jest.fn(), batchTag: jest.fn() };
    controller = new ContentController(
      contentService as unknown as ContentService,
      aggregateService as unknown as ContentAggregateService,
      batchService as unknown as ContentBatchService,
    );
  });

  it('create 委托 service 并携带 owner id', async () => {
    contentService.create.mockResolvedValue({ id: 'c-1' });
    await controller.create({} as never, USER);
    expect(contentService.create).toHaveBeenCalledWith({}, 'user-a');
  });

  it('findAll 透传分页与筛选', async () => {
    contentService.findAll.mockResolvedValue([]);
    await controller.findAll(USER, 2, 5, 'draft', 'video', 'douyin', 'kw', '2026-01-01', '2026-02-01');
    expect(contentService.findAll).toHaveBeenCalledWith(
      2,
      5,
      { status: 'draft', contentType: 'video', platform: 'douyin', keyword: 'kw', startDate: '2026-01-01', endDate: '2026-02-01' },
      USER,
    );
  });

  describe('exportContents（ids 解析分支）', () => {
    it('ids undefined → 空列表；格式化含 platform/hashtags 兜底', async () => {
      batchService.listForExport.mockResolvedValue([contentItem({ platform: null, hashtags: null })]);
      const res = {} as Response;
      await controller.exportContents(undefined, USER, res);
      expect(batchService.listForExport).toHaveBeenCalledWith([], USER);
    });

    it('ids 含空白项 → trim 后过滤', async () => {
      batchService.listForExport.mockResolvedValue([]);
      await controller.exportContents(' a , ,b ', USER, {} as Response);
      expect(batchService.listForExport).toHaveBeenCalledWith(['a', 'b'], USER);
    });
  });

  it('getVersion 未命中 → 404', async () => {
    contentService.getVersions.mockResolvedValue([{ versionNumber: 1 }]);
    await expect(controller.getVersion('c-1', 2, USER)).rejects.toThrow(NotFoundException);
  });

  it('getVersion 命中 → 返回该版本', async () => {
    contentService.getVersions.mockResolvedValue([{ versionNumber: 1 }, { versionNumber: 2 }]);
    await expect(controller.getVersion('c-1', 2, USER)).resolves.toMatchObject({ versionNumber: 2 });
  });

  it('createVersion 无 changeSummary → 默认「手动创建版本」', async () => {
    contentService.createVersion.mockResolvedValue({});
    await controller.createVersion('c-1', USER, '');
    expect(contentService.createVersion).toHaveBeenCalledWith('c-1', USER, '手动创建版本');
  });

  describe('adaptContent 参数校验', () => {
    it('dto 无 contentId → 400', async () => {
      await expect(controller.adaptContent({} as never, USER)).rejects.toThrow(BadRequestException);
    });
    it('合法 dto → 委托 aggregateService', async () => {
      aggregateService.adaptContent.mockResolvedValue({});
      await controller.adaptContent({ contentId: 'c-1' } as never, USER);
      expect(aggregateService.adaptContent).toHaveBeenCalledWith({ contentId: 'c-1' }, USER);
    });
  });

  describe('batchDelete 校验', () => {
    it('ids 非数组 → 400', async () => {
      await expect(controller.batchDelete({} as never, USER)).rejects.toThrow(BadRequestException);
    });
    it('ids 空数组 → 400', async () => {
      await expect(controller.batchDelete({ ids: [] }, USER)).rejects.toThrow(BadRequestException);
    });
    it('permanent 缺省 → false；显式 true 透传', async () => {
      batchService.batchDelete.mockResolvedValue({ deleted: 0 });
      await controller.batchDelete({ ids: ['c-1'] }, USER);
      expect(batchService.batchDelete).toHaveBeenCalledWith(['c-1'], USER, false);
      await controller.batchDelete({ ids: ['c-1'], permanent: true }, USER);
      expect(batchService.batchDelete).toHaveBeenLastCalledWith(['c-1'], USER, true);
    });
  });

  describe('batchTag 校验与 mode 三态', () => {
    it('ids 空数组 → 400（tags 校验不触达）', async () => {
      await expect(controller.batchTag({ ids: [], tags: ['x'] }, USER)).rejects.toThrow(BadRequestException);
    });
    it('tags 空数组 → 400', async () => {
      await expect(controller.batchTag({ ids: ['c-1'], tags: [] }, USER)).rejects.toThrow(BadRequestException);
    });
    it('mode 缺省/未知值 → add；replace/remove 原样透传', async () => {
      batchService.batchTag.mockResolvedValue({ updated: 0 });
      await controller.batchTag({ ids: ['c-1'], tags: ['t'] }, USER);
      expect(batchService.batchTag).toHaveBeenLastCalledWith(['c-1'], ['t'], 'add', USER);
      await controller.batchTag({ ids: ['c-1'], tags: ['t'], mode: 'replace' }, USER);
      expect(batchService.batchTag).toHaveBeenLastCalledWith(['c-1'], ['t'], 'replace', USER);
      await controller.batchTag({ ids: ['c-1'], tags: ['t'], mode: 'remove' }, USER);
      expect(batchService.batchTag).toHaveBeenLastCalledWith(['c-1'], ['t'], 'remove', USER);
    });
  });
});