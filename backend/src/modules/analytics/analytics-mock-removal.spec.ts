/**
 * P0-09: Analytics Mock 数据删除验证测试
 *
 * 验证内容：
 *   1. 平台 API 失败时（DB 查询异常），getTrackingOverview 返回 { data: null, error, partial: true }
 *   2. source='mock' 的历史记录被显式排除，partial=true 并标注受影响平台
 *      （2026-08-23 P2：getTrackingOverview 改为 SQL 聚合后，mock 过滤在 WHERE 中完成）
 *   3. getOverview 子查询失败时返回 partial=true 与受影响维度
 *   4. DataTrackingScheduler 在适配器不可用时不生成 mock 数据（返回 unavailable）
 *   5. 响应中无伪造数据（无随机数、无硬编码指标值）
 */
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { AnalyticsService } from './analytics.service';
import { DataTrackingScheduler } from './data-tracking.scheduler';
import { ContentEntity } from '../content/entities/content.entity';
import { ContentStatEntity } from '../content/entities/content-stat.entity';
import { PublishRecordEntity } from '../publish/entities/publish-record.entity';
import { PlatformAccountEntity } from '../matrix/entities/platform-account.entity';
import { DataTrackingRecordEntity } from './data-tracking-record.entity';
import { PlatformAdapterFactory } from '../platform-adapter/services/platform-adapter.factory';
import { AnalyticsService as AnalyticsSvcRef } from './analytics.service';

function trackingQbMock() {
  return {
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    groupBy: jest.fn().mockReturnThis(),
    getRawMany: jest.fn().mockResolvedValue([]),
  };
}

describe('P0-09: Analytics Mock 数据删除', () => {
  let service: AnalyticsService;
  let trackingAggregateQb: ReturnType<typeof trackingQbMock>;
  let trackingMockPlatformQb: ReturnType<typeof trackingQbMock>;
  let contentRepo: Partial<Record<string, jest.Mock>>;
  let statRepo: Partial<Record<string, jest.Mock>>;
  let recordRepo: Partial<Record<string, jest.Mock>>;
  let accountRepo: Partial<Record<string, jest.Mock>>;

  beforeEach(async () => {
    // getTrackingOverview（2026-08-23 P2 SQL 聚合）按序调用两次 createQueryBuilder：
    // 第 1 次为平台聚合行，第 2 次为 mock 平台标注查询
    trackingAggregateQb = trackingQbMock();
    trackingMockPlatformQb = trackingQbMock();
    let qbCallIdx = 0;
    const trackingRepo = {
      findOne: jest.fn(),
      create: jest.fn((dto) => dto),
      save: jest.fn(),
      createQueryBuilder: jest.fn(() => {
        const idx = qbCallIdx++;
        return idx === 0 ? trackingAggregateQb : trackingMockPlatformQb;
      }),
    };

    contentRepo = {
      createQueryBuilder: jest.fn(() => ({
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        getRawOne: jest.fn(),
      })),
    };
    statRepo = {
      createQueryBuilder: jest.fn(() => ({
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        getRawOne: jest.fn(),
      })),
    };
    recordRepo = {
      createQueryBuilder: jest.fn(() => ({
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        getRawOne: jest.fn(),
      })),
      find: jest.fn(),
    };
    accountRepo = {
      createQueryBuilder: jest.fn(() => ({
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        getRawOne: jest.fn(),
      })),
    };

    const module = await Test.createTestingModule({
      providers: [
        AnalyticsService,
        { provide: getRepositoryToken(ContentEntity), useValue: contentRepo },
        { provide: getRepositoryToken(ContentStatEntity), useValue: statRepo },
        { provide: getRepositoryToken(PublishRecordEntity), useValue: recordRepo },
        { provide: getRepositoryToken(PlatformAccountEntity), useValue: accountRepo },
        { provide: getRepositoryToken(DataTrackingRecordEntity), useValue: trackingRepo },
      ],
    }).compile();

    service = module.get<AnalyticsService>(AnalyticsService);
  });

  describe('getTrackingOverview — 平台 API/DB 失败时返回 partial', () => {
    it('SQL 聚合查询抛错时返回 { data: null, error, partial: true }', async () => {
      trackingAggregateQb.getRawMany.mockRejectedValue(new Error('数据库连接失败'));

      const result = await service.getTrackingOverview();

      expect(result.partial).toBe(true);
      expect(result.data).toBeNull();
      expect(result.error).toBeTruthy();
      expect(typeof result.error).toBe('string');
      expect(result.error).toContain('数据库连接失败');
    });

    it('响应中不含伪造数据（data 为 null，无随机指标值）', async () => {
      trackingAggregateQb.getRawMany.mockRejectedValue(new Error('连接超时'));

      const result = await service.getTrackingOverview();

      expect(result.data).toBeNull();
      // 确保没有伪造的指标值泄漏到响应中
      expect(result.affectedDimensions).toBeUndefined();
    });
  });

  describe('getTrackingOverview — source=mock 记录不入汇总并标注平台', () => {
    it('mock 平台的记录被 WHERE 排除，partial=true，标注受影响平台', async () => {
      // SQL 已排除 mock 行：douyin 无聚合行；xiaohongshu 为真实数据
      trackingAggregateQb.getRawMany.mockResolvedValue([
        {
          platform: 'xiaohongshu',
          records: '1',
          plays: '100',
          likes: '10',
          comments: '5',
          shares: '3',
          saves: '2',
          followers: '50',
        },
      ]);
      trackingMockPlatformQb.getRawMany.mockResolvedValue([{ platform: 'douyin' }]);

      const result = await service.getTrackingOverview();

      expect(result.partial).toBe(true);
      expect(result.data).not.toBeNull();
      expect(result.affectedDimensions).toContain('douyin');
      expect(result.data!.totalPlays).toBe(100);
      expect(result.data!.totalLikes).toBe(10);
      expect(result.data!.totalRecords).toBe(1);
    });

    it('全部记录为 mock 时，data 为有效空汇总，partial=true', async () => {
      trackingAggregateQb.getRawMany.mockResolvedValue([]);
      trackingMockPlatformQb.getRawMany.mockResolvedValue([{ platform: 'douyin' }]);

      const result = await service.getTrackingOverview();

      expect(result.partial).toBe(true);
      expect(result.data).not.toBeNull();
      expect(result.data!.totalPlays).toBe(0);
      expect(result.data!.totalRecords).toBe(0);
      expect(result.affectedDimensions).toContain('douyin');
    });

    it('无 mock 记录时 partial=false', async () => {
      trackingAggregateQb.getRawMany.mockResolvedValue([
        {
          platform: 'xiaohongshu',
          records: '1',
          plays: '100',
          likes: '10',
          comments: '5',
          shares: '3',
          saves: '2',
          followers: '50',
        },
      ]);
      trackingMockPlatformQb.getRawMany.mockResolvedValue([]);

      const result = await service.getTrackingOverview();

      expect(result.partial).toBe(false);
      expect(result.data!.totalPlays).toBe(100);
      expect(result.affectedDimensions).toBeUndefined();
    });
  });

  describe('getOverview — 子查询失败时返回 partial', () => {
    it('全部子查询失败时返回 { data: null, partial: true, affectedDimensions }', async () => {
      contentRepo.createQueryBuilder!.mockReturnValue({
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockRejectedValue(new Error('content 表查询失败')),
      });
      accountRepo.createQueryBuilder!.mockReturnValue({
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockRejectedValue(new Error('account 表查询失败')),
      });
      recordRepo.createQueryBuilder!.mockReturnValue({
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockRejectedValue(new Error('record 表查询失败')),
      });
      statRepo.createQueryBuilder!.mockReturnValue({
        select: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockRejectedValue(new Error('stat 表查询失败')),
      });

      const result = await service.getOverview();

      expect(result.partial).toBe(true);
      expect(result.data).toBeNull();
      expect(result.error).toBeTruthy();
      expect(result.affectedDimensions).toContain('content');
      expect(result.affectedDimensions).toContain('account');
      expect(result.affectedDimensions).toContain('publish');
      expect(result.affectedDimensions).toContain('engagement');
    });

    it('部分子查询失败时 data 有值，partial=true，标注受影响维度', async () => {
      contentRepo.createQueryBuilder!.mockReturnValue({
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue({ total: '10', published: '5', draft: '5' }),
      });
      accountRepo.createQueryBuilder!.mockReturnValue({
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue({ total: '3', active: '2' }),
      });
      recordRepo.createQueryBuilder!.mockReturnValue({
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockRejectedValue(new Error('record 表查询失败')),
      });
      statRepo.createQueryBuilder!.mockReturnValue({
        select: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue({ avgEngagementRate: '0.05' }),
      });

      const result = await service.getOverview();

      expect(result.partial).toBe(true);
      expect(result.data).not.toBeNull();
      expect(result.data!.totalContents).toBe(10);
      expect(result.affectedDimensions).toContain('publish');
      expect(result.affectedDimensions).not.toContain('content');
    });
  });

  describe('DataTrackingScheduler — 不生成 mock 数据', () => {
    it('适配器不可用时返回 source=unavailable（不生成 mock）', async () => {
      const schedulerModule = await Test.createTestingModule({
        providers: [
          DataTrackingScheduler,
          {
            provide: AnalyticsSvcRef,
            useValue: {
              findPublishedRecordsForSync: jest.fn().mockResolvedValue([]),
              updateTrackingMetrics: jest.fn(),
            },
          },
          {
            provide: getRepositoryToken(PlatformAccountEntity),
            useValue: { findOne: jest.fn() },
          },
          {
            provide: PlatformAdapterFactory,
            useValue: { has: jest.fn().mockReturnValue(false), get: jest.fn() },
          },
        ],
      }).compile();

      const scheduler = schedulerModule.get<DataTrackingScheduler>(DataTrackingScheduler);
      const record: Partial<PublishRecordEntity> = {
        id: 'rec-1',
        platform: 'douyin',
        accountId: 'acc-1',
        publishedAt: new Date(),
      };

      // pullMetricsForRecord 是私有方法，通过 runScheduledTrackingSync 间接验证
      // 适配器不存在时，has 返回 false，不会调用 updateTrackingMetrics
      const analyticsService = schedulerModule.get(AnalyticsSvcRef) as {
        updateTrackingMetrics: jest.Mock;
        findPublishedRecordsForSync: jest.Mock;
      };
      analyticsService.findPublishedRecordsForSync.mockResolvedValue([record]);

      await scheduler.runScheduledTrackingSync();

      // updateTrackingMetrics 不应被调用（因为没有真实数据可写入，且不生成 mock）
      expect(analyticsService.updateTrackingMetrics).not.toHaveBeenCalled();
    });
  });

  describe('AnalyticsResult 类型契约', () => {
    it('getTrackingOverview 返回值符合 AnalyticsResult<TrackingOverviewData> 结构', async () => {
      const result = await service.getTrackingOverview();

      expect(result).toHaveProperty('data');
      expect(result).toHaveProperty('partial');
      expect(typeof result.partial).toBe('boolean');
    });

    it('getOverview 返回值符合 AnalyticsResult<OverviewData> 结构', async () => {
      contentRepo.createQueryBuilder!.mockReturnValue({
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue({ total: '0', published: '0', draft: '0' }),
      });
      accountRepo.createQueryBuilder!.mockReturnValue({
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue({ total: '0', active: '0' }),
      });
      recordRepo.createQueryBuilder!.mockReturnValue({
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue({ total: '0', published: '0', failed: '0' }),
      });
      statRepo.createQueryBuilder!.mockReturnValue({
        select: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue({ avgEngagementRate: '0' }),
      });

      const result = await service.getOverview();

      expect(result).toHaveProperty('data');
      expect(result).toHaveProperty('partial');
      expect(typeof result.partial).toBe('boolean');
    });
  });
});
