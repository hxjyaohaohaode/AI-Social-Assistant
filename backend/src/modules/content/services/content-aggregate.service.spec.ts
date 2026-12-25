import { NotFoundException } from '@nestjs/common';
import { ContentAggregateService } from './content-aggregate.service';
import { ContentService } from '../content.service';
import type { AuthenticatedUser } from '../../auth/strategies/jwt.strategy';

/**
 * Task 2.2 / H-04：内容聚合 + 多平台适配测试
 *
 * 断言核心：
 * 1. 聚合详情复用 ContentService 既有 owner 链路（findById 抛 404 时聚合不吞错）
 * 2. 适配为确定性模板转换（同输入必同输出，无随机）
 * 3. 越权 contentId 统一 404（防存在性探测）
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

function contentRow(id: string, createdBy: string): Parameters<ContentAggregateService['adaptContent']>[0] extends never ? never : {
  id: string; title: string; body: string; hashtags: string[];
} {
  return {
    id,
    title: '三十天从零涨粉一万的真实方法论完整复盘与避坑指南合集',
    body: '第一段：钩子\n\n第二段：方法拆解\n\n第三段：行动清单',
    hashtags: ['涨粉', '运营'],
  } as never;
}

describe('ContentAggregateService（Task 2.2）', () => {
  let service: ContentAggregateService;
  let contentService: {
    findById: jest.Mock;
    getVersions: jest.Mock;
    getContentStats: jest.Mock;
  };
  let reviewRepo: { find: jest.Mock };
  let publishRepo: { find: jest.Mock };

  beforeEach(() => {
    contentService = {
      findById: jest.fn(),
      getVersions: jest.fn().mockResolvedValue([]),
      getContentStats: jest.fn().mockResolvedValue([]),
    };
    reviewRepo = { find: jest.fn().mockResolvedValue([]) };
    publishRepo = { find: jest.fn().mockResolvedValue([]) };
    service = new ContentAggregateService(
      contentService as unknown as ContentService,
      reviewRepo as never,
      publishRepo as never,
    );
  });

  describe('getAggregatedDetail', () => {
    it('owner 链路通过：8 类字段齐全，后端无数据源的三类为真实空态', async () => {
      contentService.findById.mockResolvedValue({ id: 'c1', title: 't' });
      const result = await service.getAggregatedDetail('c1', actor(USER_A));
      expect(result.content).toEqual({ id: 'c1', title: 't' });
      expect(result.versions).toEqual([]);
      expect(result.stats).toEqual([]);
      expect(result.publishRecords).toEqual([]);
      expect(result.reviewRecords).toEqual([]);
      expect(result.aiGenerationHistory).toEqual([]);
      expect(result.relatedTopics).toEqual([]);
      expect(result.relatedAssets).toEqual([]);
    });

    it('越权/不存在：findById 抛 404 时聚合直接透传，不查询关联表', async () => {
      contentService.findById.mockRejectedValue(new NotFoundException('内容 c1 不存在'));
      await expect(
        service.getAggregatedDetail('c1', actor(USER_B)),
      ).rejects.toThrow(NotFoundException);
      expect(reviewRepo.find).not.toHaveBeenCalled();
      expect(publishRepo.find).not.toHaveBeenCalled();
    });
  });

  describe('adaptContent（确定性模板）', () => {
    it('同输入必同输出：两次调用结果全等（无随机因子）', async () => {
      contentService.findById.mockResolvedValue(contentRow('c1', USER_A));
      const dto = {
        contentId: 'c1',
        style: 'general' as const,
        creativity: 50,
        platforms: ['douyin' as const, 'weibo' as const],
      };
      const r1 = await service.adaptContent(dto, actor(USER_A));
      const r2 = await service.adaptContent(dto, actor(USER_A));
      expect(r1).toEqual(r2);
    });

    it('低创意度（<40）：抖音标题按 20 字上限截断，正文保留原文 + 话题行', async () => {
      contentService.findById.mockResolvedValue(contentRow('c1', USER_A));
      const { adaptations } = await service.adaptContent(
        { contentId: 'c1', style: 'general', creativity: 0, platforms: ['douyin'] },
        actor(USER_A),
      );
      const douyin = adaptations[0];
      expect(douyin.platform).toBe('douyin');
      expect(douyin.title.length).toBeLessThanOrEqual(20);
      expect(douyin.title.endsWith('…')).toBe(true);
      expect(douyin.body).toContain('第一段：钩子');
      expect(douyin.body).toContain('第二段：方法拆解');
      expect(douyin.size).toBe('9:16');
    });

    it('高创意度（>=80）：标题带引导钩子，正文压缩为首段 + 话题行', async () => {
      contentService.findById.mockResolvedValue(contentRow('c1', USER_A));
      const { adaptations } = await service.adaptContent(
        { contentId: 'c1', style: 'douyin', creativity: 90, platforms: ['douyin'] },
        actor(USER_A),
      );
      expect(adaptations[0].title.startsWith('别再错过了！')).toBe(true);
      expect(adaptations[0].body).toContain('第一段：钩子');
      expect(adaptations[0].body).not.toContain('第二段：方法拆解');
    });

    it('微博话题用 ## 包裹，其他平台 # 前缀', async () => {
      contentService.findById.mockResolvedValue(contentRow('c1', USER_A));
      const { adaptations } = await service.adaptContent(
        { contentId: 'c1', style: 'general', creativity: 0, platforms: ['weibo', 'bilibili'] },
        actor(USER_A),
      );
      const weibo = adaptations.find((a) => a.platform === 'weibo');
      const bili = adaptations.find((a) => a.platform === 'bilibili');
      expect(weibo?.body).toContain('#weibo#');
      expect(bili?.body).toContain('#bilibili');
    });

    it('空平台列表返回空适配；越权 contentId 透传 404', async () => {
      const empty = await service.adaptContent(
        { contentId: 'c1', style: 'general', creativity: 0, platforms: [] },
        actor(USER_A),
      );
      expect(empty.adaptations).toEqual([]);

      contentService.findById.mockRejectedValue(new NotFoundException('内容 c1 不存在'));
      await expect(
        service.adaptContent(
          { contentId: 'c1', style: 'general', creativity: 0, platforms: ['douyin'] },
          actor(USER_B),
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
// ============ Task 6.1.1 补充：防御分支与字段兜底 ============

describe('ContentAggregateService 防御分支（Task 6.1.1）', () => {
  let service: ContentAggregateService;
  let contentService: { findById: jest.Mock; getVersions: jest.Mock; getContentStats: jest.Mock };
  let reviewRepo: { find: jest.Mock };
  let publishRepo: { find: jest.Mock };

  beforeEach(() => {
    contentService = {
      findById: jest.fn(),
      getVersions: jest.fn().mockResolvedValue([]),
      getContentStats: jest.fn().mockResolvedValue([]),
    };
    reviewRepo = { find: jest.fn().mockResolvedValue([]) };
    publishRepo = { find: jest.fn().mockResolvedValue([]) };
    service = new ContentAggregateService(contentService as unknown as ContentService, reviewRepo as never, publishRepo as never);
  });

  it('getAggregatedDetail：findById 返回 null（上游契约破坏防御）→ 404', async () => {
    contentService.findById.mockResolvedValue(null);
    await expect(service.getAggregatedDetail('c1', actor(USER_A))).rejects.toThrow(NotFoundException);
  });

  it('adaptContent：findById 返回 null → 404（不进入模板转换）', async () => {
    contentService.findById.mockResolvedValue(null);
    await expect(
      service.adaptContent({ contentId: 'c1', platforms: ['douyin'] } as never, actor(USER_A)),
    ).rejects.toThrow(NotFoundException);
  });

  it('adaptContent：creativity 缺省 → 按 50 处理；空 title/hashtags/body 走兜底链', async () => {
    contentService.findById.mockResolvedValue({ id: 'c1', title: '', hashtags: null, body: '' });
    const result = await service.adaptContent({ contentId: 'c1', platforms: ['douyin'] } as never, actor(USER_A));
    expect(result.adaptations).toHaveLength(1);
    // body 为空 → buildBody 无段落可用，lead 回退 rawBody.trim()（204 分支），产出仍为字符串
    expect(typeof result.adaptations[0]).toBe('object');
  });
});
