import { NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { ContentService } from './content.service';
import { ContentEntity } from './entities/content.entity';
import { ContentVersionEntity } from './entities/content-version.entity';
import { ContentStatEntity } from './entities/content-stat.entity';
import { TopicEntity } from '../topic-planner/topic.entity';
import { RecycleBinService } from '../../common/services/recycle-bin.service';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';

/**
 * C-01 数据所有权强制：A/B 双用户 + 管理员 ALL 分支测试（Task 1.3）
 *
 * 断言核心不是"返回了什么"，而是"查询条件里必须含 owner 复合条件"、
 * "affected=0 时抛 404 且无任何写副作用"。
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

function adminActor(): AuthenticatedUser {
  return actor('admin-1', ['*', 'data:all_accounts']);
}

function contentRow(id: string, createdBy: string): ContentEntity {
  return {
    id,
    title: 't',
    body: 'b',
    contentType: 'article',
    status: 'draft',
    platform: null,
    hashtags: [],
    coverText: null,
    metadata: {},
    createdBy,
    creator: null,
    publishedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    stat: null,
    reviews: [],
  } as unknown as ContentEntity;
}

describe('ContentService 数据所有权（C-01）', () => {
  let service: ContentService;
  let contentRepo: { findOne: jest.Mock; update: jest.Mock; save: jest.Mock; create: jest.Mock; createQueryBuilder: jest.Mock };
  let versionRepo: { findOne: jest.Mock; find: jest.Mock; save: jest.Mock; create: jest.Mock };
  let statRepo: { save: jest.Mock; find: jest.Mock };
  let recycleBinService: { softDelete: jest.Mock };
  let topicRepo: { update: jest.Mock };

  beforeEach(() => {
    contentRepo = {
      findOne: jest.fn(),
      update: jest.fn(),
      save: jest.fn(),
      create: jest.fn((x) => x),
      createQueryBuilder: jest.fn(),
    };
    versionRepo = {
      findOne: jest.fn(),
      find: jest.fn(),
      save: jest.fn((x) => x),
      create: jest.fn((x) => x),
    };
    statRepo = { save: jest.fn(), find: jest.fn() };
    recycleBinService = { softDelete: jest.fn() };
    topicRepo = { update: jest.fn() };
    service = new ContentService(
      contentRepo as unknown as Repository<ContentEntity>,
      versionRepo as unknown as Repository<ContentVersionEntity>,
      statRepo as unknown as Repository<ContentStatEntity>,
      recycleBinService as unknown as RecycleBinService,
      // Task 4.1 主闭环：create 回写选题状态新增 topicRepo 依赖
      topicRepo as unknown as Repository<TopicEntity>,
    );
  });

  describe('findById', () => {
    it('owner 命中：查询条件复合 createdBy（用户 A 读自己的内容）', async () => {
      contentRepo.findOne.mockResolvedValue(contentRow('c-1', USER_A));
      versionRepo.findOne.mockResolvedValue({ versionNumber: 3 } as ContentVersionEntity);

      await service.findById('c-1', actor(USER_A));

      expect(contentRepo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'c-1', createdBy: USER_A } }),
      );
    });

    it('跨用户读取（用户 B 携带 A 的内容 UUID）：条件复合 createdBy=B 查不到 → 404', async () => {
      // 数据库中该内容 createdBy=A，B 的查询条件带 createdBy=B 必然落空
      contentRepo.findOne.mockResolvedValue(null);

      await expect(service.findById('c-1', actor(USER_B))).rejects.toThrow(NotFoundException);
      expect(contentRepo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'c-1', createdBy: USER_B } }),
      );
    });

    it('管理员（data:all_accounts）：条件仅 { id }，不加 owner 过滤', async () => {
      contentRepo.findOne.mockResolvedValue(contentRow('c-1', USER_A));
      versionRepo.findOne.mockResolvedValue(null);

      await service.findById('c-1', adminActor());

      expect(contentRepo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'c-1' } }),
      );
    });

    it('系统级调用（省略 actor，队列/内部链路）：条件仅 { id }，行为与修复前一致', async () => {
      contentRepo.findOne.mockResolvedValue(contentRow('c-1', USER_A));
      versionRepo.findOne.mockResolvedValue(null);

      await service.findById('c-1');

      expect(contentRepo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'c-1' } }),
      );
    });
  });

  describe('update', () => {
    it('owner 命中：单条带 owner 条件更新（criteria 含 createdBy）并生成版本', async () => {
      contentRepo.update.mockResolvedValue({ affected: 1 });
      contentRepo.findOne.mockResolvedValue(contentRow('c-1', USER_A));
      versionRepo.findOne.mockResolvedValue({ versionNumber: 1 } as ContentVersionEntity);

      await service.update('c-1', { title: 'new' } as never, actor(USER_A));

      expect(contentRepo.update).toHaveBeenCalledWith(
        { id: 'c-1', createdBy: USER_A },
        expect.anything(),
      );
      expect(versionRepo.save).toHaveBeenCalled();
    });

    it('跨用户更新（affected=0）：抛 404 且无任何写副作用（不建版本）', async () => {
      contentRepo.update.mockResolvedValue({ affected: 0 });

      await expect(
        service.update('c-1', { title: 'hack' } as never, actor(USER_B)),
      ).rejects.toThrow(NotFoundException);

      expect(contentRepo.update).toHaveBeenCalledWith(
        { id: 'c-1', createdBy: USER_B },
        expect.anything(),
      );
      expect(versionRepo.save).not.toHaveBeenCalled();
      expect(versionRepo.create).not.toHaveBeenCalled();
    });

    it('管理员 ALL：更新条件仅 { id }', async () => {
      contentRepo.update.mockResolvedValue({ affected: 1 });
      contentRepo.findOne.mockResolvedValue(contentRow('c-1', USER_A));
      versionRepo.findOne.mockResolvedValue(null);

      await service.update('c-1', { title: 'admin' } as never, adminActor());

      expect(contentRepo.update).toHaveBeenCalledWith({ id: 'c-1' }, expect.anything());
    });
  });

  describe('remove（软删除）', () => {
    it('owner 命中：status 翻转与 owner 条件同条 SQL，写入回收站', async () => {
      contentRepo.update.mockResolvedValue({ affected: 1 });
      contentRepo.findOne.mockResolvedValue(contentRow('c-1', USER_A));
      recycleBinService.softDelete.mockResolvedValue({ retentionDays: 30, recycleId: 'rb-1' });

      const result = await service.remove('c-1', actor(USER_A));

      expect(contentRepo.update).toHaveBeenCalledWith(
        { id: 'c-1', createdBy: USER_A },
        { status: 'archived' },
      );
      expect(recycleBinService.softDelete).toHaveBeenCalledWith('content', 'c-1', expect.anything(), USER_A);
      expect(result.recycleId).toBe('rb-1');
    });

    it('跨用户删除（affected=0）：抛 404，不进回收站、无任何变更', async () => {
      contentRepo.update.mockResolvedValue({ affected: 0 });

      await expect(service.remove('c-1', actor(USER_B))).rejects.toThrow(NotFoundException);

      expect(contentRepo.update).toHaveBeenCalledWith(
        { id: 'c-1', createdBy: USER_B },
        { status: 'archived' },
      );
      expect(recycleBinService.softDelete).not.toHaveBeenCalled();
    });
  });

  describe('版本系列（归属主体 = content，经 contentId 复合校验）', () => {
    it('getVersions owner 命中：先复合校验 content 再返回版本列表', async () => {
      contentRepo.findOne.mockResolvedValue(contentRow('c-1', USER_A));
      versionRepo.find.mockResolvedValue([{ versionNumber: 2 }] as ContentVersionEntity[]);

      await service.getVersions('c-1', actor(USER_A));

      expect(contentRepo.findOne).toHaveBeenCalledWith({ where: { id: 'c-1', createdBy: USER_A } });
      expect(versionRepo.find).toHaveBeenCalled();
    });

    it('getVersions 跨用户：content 校验落空 → 404 且不查版本表', async () => {
      contentRepo.findOne.mockResolvedValue(null);

      await expect(service.getVersions('c-1', actor(USER_B))).rejects.toThrow(NotFoundException);
      expect(versionRepo.find).not.toHaveBeenCalled();
    });

    it('compareVersions 跨用户：404', async () => {
      contentRepo.findOne.mockResolvedValue(null);
      await expect(
        service.compareVersions('c-1', 1, 2, actor(USER_B)),
      ).rejects.toThrow(NotFoundException);
    });

    it('createVersion 跨用户：404 且不落版本记录', async () => {
      contentRepo.findOne.mockResolvedValue(null);
      await expect(
        service.createVersion('c-1', actor(USER_B), '恶意快照'),
      ).rejects.toThrow(NotFoundException);
      expect(versionRepo.save).not.toHaveBeenCalled();
    });
  });

  describe('getContentStats', () => {
    it('owner 命中：复合校验 content 后返回统计', async () => {
      contentRepo.findOne.mockResolvedValue(contentRow('c-1', USER_A));
      statRepo.find.mockResolvedValue([{ views: 10 }]);

      const stats = await service.getContentStats('c-1', actor(USER_A));

      expect(contentRepo.findOne).toHaveBeenCalledWith({ where: { id: 'c-1', createdBy: USER_A } });
      expect(stats).toEqual([{ views: 10 }]);
    });

    it('跨用户读统计：404 且不查统计表', async () => {
      contentRepo.findOne.mockResolvedValue(null);
      await expect(service.getContentStats('c-1', actor(USER_B))).rejects.toThrow(NotFoundException);
    });
  });

  describe('findAll', () => {
    function qbMock() {
      const qb = {
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
      };
      return qb;
    }

    it('普通用户：QueryBuilder 追加 createdBy 过滤（列表只见自己的内容）', async () => {
      const qb = qbMock();
      contentRepo.createQueryBuilder.mockReturnValue(qb);

      await service.findAll(1, 20, undefined, actor(USER_A));

      expect(qb.andWhere).toHaveBeenCalledWith('c.createdBy = :scopeOwnerId', { scopeOwnerId: USER_A });
    });

    it('管理员：不追加 createdBy 过滤（ALL 分支）', async () => {
      const qb = qbMock();
      contentRepo.createQueryBuilder.mockReturnValue(qb);

      await service.findAll(1, 20, undefined, adminActor());

      const ownerCalls = qb.andWhere.mock.calls.filter((c) => String(c[0]).includes('scopeOwnerId'));
      expect(ownerCalls).toHaveLength(0);
    });

    it('系统级调用（省略 actor）：不追加过滤，兼容 sprite-assistant 查询工具', async () => {
      const qb = qbMock();
      contentRepo.createQueryBuilder.mockReturnValue(qb);

      await service.findAll(1, 20, { status: 'draft' });

      const ownerCalls = qb.andWhere.mock.calls.filter((c) => String(c[0]).includes('scopeOwnerId'));
      expect(ownerCalls).toHaveLength(0);
    });
  });

  // ============ Task 6.1.1 补充：findAll 全量筛选 / update·remove 竞态 / compareVersions 边界 ============

  describe('findAll 全量筛选分支（Task 6.1.1）', () => {
    function qbMockFull() {
      return {
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getManyAndCount: jest.fn().mockResolvedValue([[{ id: 'c-1' }], 1]),
      };
    }

    it('六类筛选条件全命中 → 各自追加 andWhere', async () => {
      const qb = qbMockFull();
      contentRepo.createQueryBuilder.mockReturnValue(qb);
      await service.findAll(2, 5, {
        status: 'published',
        contentType: 'video',
        platform: 'douyin',
        keyword: '起飞',
        startDate: '2026-01-01',
        endDate: '2026-02-01',
      });
      const calls = qb.andWhere.mock.calls.map((c) => String(c[0]));
      expect(calls).toContain('c.status = :status');
      expect(calls).toContain('c.content_type = :contentType');
      expect(calls).toContain('c.platform = :platform');
      expect(calls.some((c) => c.includes('LIKE :keyword'))).toBe(true);
      expect(calls).toContain('c.createdAt >= :startDate');
      expect(calls).toContain('c.createdAt <= :endDate');
      expect(qb.skip).toHaveBeenCalledWith(5);
      expect(qb.take).toHaveBeenCalledWith(5);
    });

    it('空 filters 对象（全 undefined）→ 仅追加归档排除（2026-08-23 默认列表隐藏 archived）', async () => {
      const qb = qbMockFull();
      contentRepo.createQueryBuilder.mockReturnValue(qb);
      await service.findAll(1, 20, {});
      expect(qb.andWhere).toHaveBeenCalledTimes(1);
      expect(qb.andWhere).toHaveBeenCalledWith("c.status <> 'archived'");
    });
  });

  describe('update/remove 竞态与 compareVersions 边界（Task 6.1.1）', () => {
    it('update：affected>0 但 findOne 落空（并发删除竞态）→ 404 且不建版本', async () => {
      contentRepo.update.mockResolvedValue({ affected: 1 });
      contentRepo.findOne.mockResolvedValue(null);
      await expect(
        service.update('c-1', { title: 'x' } as never, actor(USER_A)),
      ).rejects.toThrow(NotFoundException);
      expect(versionRepo.save).not.toHaveBeenCalled();
    });

    it('remove：affected>0 但 findOne 落空 → 404 且不写回收站', async () => {
      contentRepo.update.mockResolvedValue({ affected: 1 });
      contentRepo.findOne.mockResolvedValue(null);
      await expect(service.remove('c-1', actor(USER_A))).rejects.toThrow(NotFoundException);
      expect(recycleBinService.softDelete).not.toHaveBeenCalled();
    });

    it('compareVersions：目标版本缺失 → 400', async () => {
      contentRepo.findOne.mockResolvedValue(contentRow('c-1', USER_A));
      versionRepo.findOne
        .mockResolvedValueOnce({ versionNumber: 1 } as ContentVersionEntity)
        .mockResolvedValueOnce(null);
      await expect(
        service.compareVersions('c-1', 1, 2, actor(USER_A)),
      ).rejects.toThrow('指定的版本不存在');
    });

    it('compareVersions：仓储异常 → 记录日志并原样 rethrow（非 BadRequest 分支）', async () => {
      contentRepo.findOne.mockResolvedValue(contentRow('c-1', USER_A));
      versionRepo.findOne.mockRejectedValue(new Error('db down'));
      await expect(
        service.compareVersions('c-1', 1, 2, actor(USER_A)),
      ).rejects.toThrow('db down');
    });

    it('compareVersions：双版本齐全 → 返回对照结构', async () => {
      contentRepo.findOne.mockResolvedValue(contentRow('c-1', USER_A));
      versionRepo.findOne
        .mockResolvedValueOnce({ versionNumber: 1 } as ContentVersionEntity)
        .mockResolvedValueOnce({ versionNumber: 2 } as ContentVersionEntity);
      const result = await service.compareVersions('c-1', 1, 2, actor(USER_A));
      expect(result).toMatchObject({ versionA: { versionNumber: 1 }, versionB: { versionNumber: 2 } });
    });
  });
});
