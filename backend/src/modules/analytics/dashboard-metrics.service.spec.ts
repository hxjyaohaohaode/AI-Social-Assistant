import { BadRequestException } from '@nestjs/common';
import { DashboardMetricsService } from './dashboard-metrics.service';

/**
 * Task 2.2 / H-04：四维看板指标测试
 *
 * 断言核心：
 * 1. 全部指标来自真实 SQL 聚合（mock repo 的 raw 返回值原样入指标，无 mock 数值生成）
 * 2. dimension 白名单校验（400）
 * 3. 单个子查询失败不拖垮维度（缺失项省略而非伪造 0）
 * 4. heatmap DOW 换算：PG 周日=0 → 前端契约周一=0
 */
function rawRepo() {
  return { createQueryBuilder: jest.fn() };
}

function chainMock(rows: unknown | Error) {
  const qb: Record<string, jest.Mock> = {};
  const methods = ['select', 'addSelect', 'where', 'andWhere', 'groupBy', 'orderBy', 'limit', 'innerJoin', 'getRawOne', 'getRawMany'];
  for (const m of methods) {
    qb[m] = jest.fn().mockReturnThis();
  }
  if (rows instanceof Error) {
    qb.getRawOne.mockRejectedValue(rows);
    qb.getRawMany.mockRejectedValue(rows);
  } else if (Array.isArray(rows)) {
    qb.getRawMany.mockResolvedValue(rows);
    qb.getRawOne.mockResolvedValue({});
  } else {
    qb.getRawOne.mockResolvedValue(rows);
    qb.getRawMany.mockResolvedValue([]);
  }
  return qb;
}

describe('DashboardMetricsService（Task 2.2）', () => {
  let service: DashboardMetricsService;
  let contentRepo: ReturnType<typeof rawRepo>;
  let statRepo: ReturnType<typeof rawRepo>;
  let trackingRepo: ReturnType<typeof rawRepo>;
  let leadRepo: ReturnType<typeof rawRepo>;
  let callLogRepo: ReturnType<typeof rawRepo>;

  beforeEach(() => {
    contentRepo = rawRepo();
    statRepo = rawRepo();
    trackingRepo = rawRepo();
    leadRepo = rawRepo();
    callLogRepo = rawRepo();
    service = new DashboardMetricsService(
      contentRepo as never,
      statRepo as never,
      trackingRepo as never,
      leadRepo as never,
      callLogRepo as never,
    );
  });

  it('非法 dimension 抛 400', async () => {
    await expect(service.getMetrics('unknown')).rejects.toThrow(BadRequestException);
  });

  it('content 维度：SQL 聚合值原样进入指标 + 排行 ratio 计算', async () => {
    contentRepo.createQueryBuilder.mockReturnValue(chainMock({
      total: '10', todayNew: '2', pending: '3', published: '4', draft: '1',
    }));
    statRepo.createQueryBuilder.mockReturnValueOnce(chainMock({
      views: '1000', likes: '100', comments: '10', shares: '5', saves: '8', engagement: '0.123',
    })).mockReturnValueOnce(chainMock([
      { id: 'c1', title: '爆款', views: '500' },
      { id: 'c2', title: '次爆款', views: '250' },
    ]));
    const res = await service.getMetrics('platform');
    expect(res.metrics.map((m) => m.value)).toEqual([1000, 100, 10, 5, 8, 0.123]);

    const contentRes = await service.getMetrics('content');
    expect(contentRes.ranking?.[0]).toMatchObject({ id: 'c1', label: '爆款', value: 500, ratio: 1 });
    expect(contentRes.ranking?.[1].ratio).toBeCloseTo(0.5);
  });

  it('customer 维度：转化率进度环 = converted/total（真实计算，非 mock）', async () => {
    leadRepo.createQueryBuilder.mockReturnValue(chainMock({
      total: '40', new30d: '12', converted: '8', avgScore: '63.75',
    }));
    const res = await service.getMetrics('customer');
    expect(res.progress).toEqual({ title: '线索转化率', percent: 20, subtitle: '已转化 8 / 40' });
    expect(res.metrics.find((m) => m.key === 'avg_score')?.value).toBe(63.8);
  });

  it('ai 维度：heatmap DOW 由 PG 周日制换算为契约周一制', async () => {
    callLogRepo.createQueryBuilder
      .mockReturnValueOnce(chainMock({
        calls: '20', tokens: '3000', cost: '1.5', avgDuration: '800', success: '18',
      }))
      .mockReturnValueOnce(chainMock([
        { dow: '0', hour: '10', calls: '5' },
        { dow: '1', hour: '11', calls: '7' },
      ]));
    const res = await service.getMetrics('ai');
    expect(res.metrics.find((m) => m.key === 'success_rate')?.value).toBe(90);
    expect(res.heatmap).toEqual([
      { dayOfWeek: 6, hour: 10, value: 5 },
      { dayOfWeek: 0, hour: 11, value: 7 },
    ]);
  });

  it('子查询失败：维度仍返回，缺失项省略（禁止伪造 0）', async () => {
    contentRepo.createQueryBuilder.mockReturnValue(chainMock(new Error('db down')));
    statRepo.createQueryBuilder.mockReturnValue(chainMock(new Error('db down')));
    const res = await service.getMetrics('content');
    expect(res.metrics).toEqual([]);
    expect(res.ranking).toBeUndefined();
  });
});