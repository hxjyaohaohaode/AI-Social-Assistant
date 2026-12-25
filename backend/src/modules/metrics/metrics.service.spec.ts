import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { MetricsService } from './metrics.service';
import { ReportRoutePerformanceDto, RoutePerformanceMetricDto } from './dto/report-route-performance.dto';
import { ReportWebVitalsDto } from './dto/report-web-vitals.dto';
import { MetricsRoutePerformanceEntity } from './entities/metrics-route-performance.entity';
import { MetricsWebVitalsEntity } from './entities/metrics-web-vitals.entity';

/**
 * MetricsService / DTO 单元测试 — Task 2.3 指标接收端。
 *
 * 覆盖场景：
 *   1. 落库映射：route_load / api_timing 混合批次逐行展开、字段分派正确
 *   2. Web Vitals 落库：viewport 传递与 null 兜底
 *   3. 聚合查询：percentile_cont 返回字符串（pg 驱动行为）时的稳定结构化输出
 *   4. DTO 契约校验：非法 type / 未知字段 / 空数组 / 超长字段全部拒绝（400 语义），
 *      与前端 route-performance.ts / performance-monitor.ts 的真实 payload 对齐
 *
 * 信息时效：截至 2026-08-14
 */
describe('MetricsService', () => {
  let service: MetricsService;
  let routePerfRepo: { save: jest.Mock; query: jest.Mock };
  let vitalsRepo: { save: jest.Mock; query: jest.Mock };

  beforeEach(async () => {
    routePerfRepo = { save: jest.fn().mockResolvedValue([]), query: jest.fn() };
    vitalsRepo = { save: jest.fn().mockResolvedValue([]), query: jest.fn() };
    const moduleRef = await Test.createTestingModule({
      providers: [
        MetricsService,
        { provide: getRepositoryToken(MetricsRoutePerformanceEntity), useValue: routePerfRepo },
        { provide: getRepositoryToken(MetricsWebVitalsEntity), useValue: vitalsRepo },
      ],
    }).compile();
    service = moduleRef.get(MetricsService);
  });

  describe('recordRoutePerformance', () => {
    it('route_load 与 api_timing 混合批次逐行展开并落库', async () => {
      const dto = plainToInstance(ReportRoutePerformanceDto, {
        metrics: [
          { type: 'route_load', pathname: '/dashboard', duration: 123.4, exceeded: false, timestamp: 1699999999000 },
          { type: 'api_timing', url: '/api/contents', method: 'GET', status: 200, duration: 2345.6, exceeded: true, timestamp: 1699999999999 },
        ],
        userAgent: 'Mozilla/5.0 test',
      });
      const result = await service.recordRoutePerformance(dto, 'user-uuid-1');

      expect(result).toEqual({ accepted: 2 });
      expect(routePerfRepo.save).toHaveBeenCalledTimes(1);
      const rows = routePerfRepo.save.mock.calls[0][0] as MetricsRoutePerformanceEntity[];
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({
        metricType: 'route_load',
        pathname: '/dashboard',
        url: null,
        method: null,
        status: null,
        durationMs: 123.4,
        exceeded: false,
        clientTimestamp: 1699999999000,
        userAgent: 'Mozilla/5.0 test',
        reportedBy: 'user-uuid-1',
      });
      expect(rows[1]).toMatchObject({
        metricType: 'api_timing',
        pathname: null,
        url: '/api/contents',
        method: 'GET',
        status: 200,
        durationMs: 2345.6,
        exceeded: true,
      });
    });

    it('userAgent 缺失时兜底 unknown', async () => {
      const dto = plainToInstance(ReportRoutePerformanceDto, {
        metrics: [
          { type: 'route_load', pathname: '/x', duration: 10, exceeded: false, timestamp: 1 },
        ],
      });
      await service.recordRoutePerformance(dto, 'u1');
      const rows = routePerfRepo.save.mock.calls[0][0] as unknown[];
      expect((rows[0] as MetricsRoutePerformanceEntity).userAgent).toBe('unknown');
    });
  });

  describe('recordWebVitals', () => {
    it('viewport 尺寸随批次逐行传递', async () => {
      const dto = plainToInstance(ReportWebVitalsDto, {
        metrics: [
          { name: 'LCP', value: 1234.5, rating: 'good', id: 'v3-abc', timestamp: 1699999999000, pathname: '/dashboard' },
          { name: 'CLS', value: 0.02, rating: 'good', id: 'v3-def', timestamp: 1699999999999, pathname: '/dashboard' },
        ],
        userAgent: 'UA',
        viewport: { width: 1920, height: 1080 },
      });
      const result = await service.recordWebVitals(dto, 'user-uuid-2');

      expect(result).toEqual({ accepted: 2 });
      const rows = vitalsRepo.save.mock.calls[0][0] as MetricsWebVitalsEntity[];
      expect(rows[0]).toMatchObject({
        name: 'LCP',
        value: 1234.5,
        rating: 'good',
        metricId: 'v3-abc',
        pathname: '/dashboard',
        viewportWidth: 1920,
        viewportHeight: 1080,
        reportedBy: 'user-uuid-2',
      });
    });

    it('viewport 为 null 时视口列落 null', async () => {
      const dto = plainToInstance(ReportWebVitalsDto, {
        metrics: [
          { name: 'INP', value: 120, rating: 'needs-improvement', id: 'v3-x', timestamp: 1, pathname: '/x' },
        ],
        viewport: null,
      });
      await service.recordWebVitals(dto, 'u1');
      const rows = vitalsRepo.save.mock.calls[0][0] as MetricsWebVitalsEntity[];
      expect(rows[0].viewportWidth).toBeNull();
      expect(rows[0].viewportHeight).toBeNull();
    });
  });

  describe('getOverview', () => {
    it('聚合四段查询并输出稳定结构（pg 数值字符串 → number）', async () => {
      routePerfRepo.query
        .mockResolvedValueOnce([{ p95: '3450.7', avg: '1120.2', samples: '42', exceeded: '5' }])
        .mockResolvedValueOnce([{ p95: '2100.5', avg: '820.1', samples: '100', exceeded: '12' }])
        .mockResolvedValueOnce([
          { pathname: '/dashboard', samples: '10', avg_ms: 5000, p95_ms: 6200, exceeded_count: 8 },
        ]);
      vitalsRepo.query.mockResolvedValueOnce([
        { name: 'LCP', samples: '30', p95: 2400.5, avg: 1800.1, good: 20, needs_improvement: 7, poor: 3 },
      ]);

      const overview = await service.getOverview(24, 10);

      expect(overview.windowHours).toBe(24);
      expect(overview.routeLoad).toEqual({ p95Ms: 3450.7, avgMs: 1120.2, samples: 42, exceeded: 5 });
      expect(overview.apiTiming).toEqual({ p95Ms: 2100.5, avgMs: 820.1, samples: 100, exceeded: 12 });
      expect(overview.slowRoutes[0]).toMatchObject({ pathname: '/dashboard', samples: 10 });
      expect(overview.webVitals[0]).toMatchObject({ name: 'LCP', good: 20, poor: 3 });
      // 空窗口防护：参数化占位符顺序 hours → slowLimit
      expect(routePerfRepo.query).toHaveBeenNthCalledWith(
        3,
        expect.stringContaining('LIMIT $2'),
        [24, 10],
      );
    });
  });
});

describe('Metrics DTO 校验（对齐全局 ValidationPipe：whitelist + forbidNonWhitelisted）', () => {
  const validRouteLoad = {
    type: 'route_load',
    pathname: '/content/list',
    duration: 3200,
    exceeded: true,
    timestamp: 1699999999999,
  };

  async function validateDto(dto: object): Promise<number> {
    const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
    return errors.length;
  }

  it('合法 route_load / api_timing payload 通过', async () => {
    const dto = plainToInstance(ReportRoutePerformanceDto, {
      metrics: [
        validRouteLoad,
        { type: 'api_timing', url: '/api/leads', method: 'POST', status: 429, duration: 2500, exceeded: true, timestamp: 1 },
      ],
      userAgent: 'UA',
    });
    expect(await validateDto(dto)).toBe(0);
  });

  it('非法 type 拒绝', async () => {
    const dto = plainToInstance(ReportRoutePerformanceDto, {
      metrics: [{ ...validRouteLoad, type: 'evil' }],
    });
    expect(await validateDto(dto)).toBeGreaterThan(0);
  });

  it('未知字段拒绝（forbidNonWhitelisted 语义）', async () => {
    const dto = plainToInstance(ReportRoutePerformanceDto, {
      metrics: [{ ...validRouteLoad, script: '<script>' }],
    });
    expect(await validateDto(dto)).toBeGreaterThan(0);
  });

  it('空 metrics 数组拒绝', async () => {
    const dto = plainToInstance(ReportRoutePerformanceDto, { metrics: [] });
    expect(await validateDto(dto)).toBeGreaterThan(0);
  });

  it('超长 pathname / 缺 duration 拒绝', async () => {
    const long = { ...validRouteLoad, pathname: 'x'.repeat(600) };
    const noDuration = { type: 'route_load', pathname: '/x', exceeded: false, timestamp: 1 };
    expect(await validateDto(plainToInstance(ReportRoutePerformanceDto, { metrics: [long] }))).toBeGreaterThan(0);
    expect(await validateDto(plainToInstance(ReportRoutePerformanceDto, { metrics: [noDuration] }))).toBeGreaterThan(0);
  });

  it('RoutePerformanceMetricDto 嵌套校验生效（duration 越界拒绝）', async () => {
    const nested = plainToInstance(RoutePerformanceMetricDto, { ...validRouteLoad, duration: 999_999_999 });
    expect((await validate(nested)).length).toBeGreaterThan(0);
  });

  it('Web Vitals：非法 rating / 未知 name / 缺 pathname 拒绝', async () => {
    const base = { value: 100, id: 'v3-1', timestamp: 1, pathname: '/x' };
    const badRating = plainToInstance(ReportWebVitalsDto, {
      metrics: [{ ...base, name: 'LCP', rating: 'excellent' }],
    });
    const badName = plainToInstance(ReportWebVitalsDto, {
      metrics: [{ ...base, name: 'XYZ', rating: 'good' }],
    });
    // 去掉 pathname 后构造（对象展开无法删字段，这里显式构造）
    const noPath = plainToInstance(ReportWebVitalsDto, {
      metrics: [{ value: 100, id: 'v3-1', timestamp: 1, name: 'LCP', rating: 'good' }],
    });
    expect(await validateDto(badRating)).toBeGreaterThan(0);
    expect(await validateDto(badName)).toBeGreaterThan(0);
    expect(await validateDto(noPath)).toBeGreaterThan(0);
  });
});
