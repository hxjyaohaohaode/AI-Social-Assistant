import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ReportRoutePerformanceDto } from './dto/report-route-performance.dto';
import { ReportWebVitalsDto } from './dto/report-web-vitals.dto';
import { MetricsRoutePerformanceEntity } from './entities/metrics-route-performance.entity';
import { MetricsWebVitalsEntity } from './entities/metrics-web-vitals.entity';

/**
 * 指标接收与聚合服务（Task 2.3 / M-04）。
 *
 * 设计意图：
 *   1. 接收前端 sendBeacon 批量上报（route-performance / web-vitals），
 *      逐条展开为实体行落库——上报失败只 warn 不抛（性能指标非关键链路，
 *      不能因监控数据影响业务响应）
 *   2. 轻量聚合查询：时间窗口内 P95（percentile_cont）、慢路由 Top N、
 *      Web Vitals 各指标 P95 与评分分布，供 GET /metrics/overview 使用
 *
 * 为什么不用 analytics 模块：analytics 是业务数据分析（看板/趋势/排行），
 * metrics 是前端性能监控，二者数据域与消费方不同，独立演进互不干扰。
 *
 * 信息时效：截至 2026-08-14
 */
@Injectable()
export class MetricsService {
  private readonly logger = new Logger(MetricsService.name);

  constructor(
    @InjectRepository(MetricsRoutePerformanceEntity)
    private readonly routePerfRepo: Repository<MetricsRoutePerformanceEntity>,
    @InjectRepository(MetricsWebVitalsEntity)
    private readonly vitalsRepo: Repository<MetricsWebVitalsEntity>,
  ) {}

  /** 路由性能批量落库，返回入库条数（失败抛错由全局过滤器兜底为 5xx） */
  async recordRoutePerformance(
    dto: ReportRoutePerformanceDto,
    reportedBy: string,
  ): Promise<{ accepted: number }> {
    const userAgent = dto.userAgent ?? 'unknown';
    const rows = dto.metrics.map((m) => {
      const row = new MetricsRoutePerformanceEntity();
      row.metricType = m.type;
      row.pathname = m.pathname ?? null;
      row.url = m.url ?? null;
      row.method = m.method ?? null;
      row.status = m.status ?? null;
      row.durationMs = m.duration;
      row.exceeded = m.exceeded;
      // bigint 列经 pg 驱动以字符串往返，统一转 number 存取
      row.clientTimestamp = m.timestamp;
      row.userAgent = userAgent;
      row.reportedBy = reportedBy;
      return row;
    });
    await this.routePerfRepo.save(rows);
    return { accepted: rows.length };
  }

  /** Web Vitals 批量落库 */
  async recordWebVitals(
    dto: ReportWebVitalsDto,
    reportedBy: string,
  ): Promise<{ accepted: number }> {
    const userAgent = dto.userAgent ?? 'unknown';
    const vw = dto.viewport?.width ?? null;
    const vh = dto.viewport?.height ?? null;
    const rows = dto.metrics.map((m) => {
      const row = new MetricsWebVitalsEntity();
      row.name = m.name;
      row.value = m.value;
      row.rating = m.rating;
      row.metricId = m.id;
      row.pathname = m.pathname;
      row.viewportWidth = vw;
      row.viewportHeight = vh;
      row.clientTimestamp = m.timestamp;
      row.userAgent = userAgent;
      row.reportedBy = reportedBy;
      return row;
    });
    await this.vitalsRepo.save(rows);
    return { accepted: rows.length };
  }

  /**
   * 聚合概览：时间窗口内路由/API P95 + 慢路由 Top N + Web Vitals 分布。
   *
   * hours/slowLimit 已在 Controller 层完成范围校验（1-168 / 1-50）。
   * SQL 参数全部走占位符绑定（make_interval(hours => $1)），无字符串拼接。
   */
  async getOverview(
    hours: number,
    slowLimit: number,
  ): Promise<MetricsOverview> {
    const [routeAgg] = await this.routePerfRepo.query(
      `SELECT
         percentile_cont(0.95) WITHIN GROUP (ORDER BY duration_ms) AS p95,
         avg(duration_ms) AS avg,
         count(*) AS samples,
         sum(CASE WHEN exceeded THEN 1 ELSE 0 END) AS exceeded
       FROM metrics_route_performance
       WHERE metric_type = 'route_load' AND created_at >= NOW() - make_interval(hours => $1)`,
      [hours],
    );
    const [apiAgg] = await this.routePerfRepo.query(
      `SELECT
         percentile_cont(0.95) WITHIN GROUP (ORDER BY duration_ms) AS p95,
         avg(duration_ms) AS avg,
         count(*) AS samples,
         sum(CASE WHEN exceeded THEN 1 ELSE 0 END) AS exceeded
       FROM metrics_route_performance
       WHERE metric_type = 'api_timing' AND created_at >= NOW() - make_interval(hours => $1)`,
      [hours],
    );
    const slowRoutes = await this.routePerfRepo.query(
      `SELECT
         pathname,
         count(*) AS samples,
         avg(duration_ms)::float8 AS avg_ms,
         percentile_cont(0.95) WITHIN GROUP (ORDER BY duration_ms)::float8 AS p95_ms,
         sum(CASE WHEN exceeded THEN 1 ELSE 0 END)::int AS exceeded_count
       FROM metrics_route_performance
       WHERE metric_type = 'route_load' AND pathname IS NOT NULL
         AND created_at >= NOW() - make_interval(hours => $1)
       GROUP BY pathname
       ORDER BY avg_ms DESC
       LIMIT $2`,
      [hours, slowLimit],
    );
    const vitals = await this.vitalsRepo.query(
      `SELECT
         name,
         count(*) AS samples,
         percentile_cont(0.95) WITHIN GROUP (ORDER BY value)::float8 AS p95,
         avg(value)::float8 AS avg,
         sum(CASE WHEN rating = 'good' THEN 1 ELSE 0 END)::int AS good,
         sum(CASE WHEN rating = 'needs-improvement' THEN 1 ELSE 0 END)::int AS needs_improvement,
         sum(CASE WHEN rating = 'poor' THEN 1 ELSE 0 END)::int AS poor
       FROM metrics_web_vitals
       WHERE created_at >= NOW() - make_interval(hours => $1)
       GROUP BY name`,
      [hours],
    );

    return {
      windowHours: hours,
      routeLoad: toDurationSummary(routeAgg),
      apiTiming: toDurationSummary(apiAgg),
      // pg 驱动对 count(*)/sum() 返回字符串，此处统一规范化为 number，
      // 前端消费方（聚合看板）免于处理字符串数值
      slowRoutes: (slowRoutes as Record<string, unknown>[]).map((r) => ({
        pathname: String(r.pathname ?? ''),
        samples: toNumberOrZero(r.samples),
        avg_ms: toNumberOrNull(r.avg_ms) ?? 0,
        p95_ms: toNumberOrNull(r.p95_ms) ?? 0,
        exceeded_count: toNumberOrZero(r.exceeded_count),
      })),
      webVitals: (vitals as Record<string, unknown>[]).map((r) => ({
        name: String(r.name ?? ''),
        samples: toNumberOrZero(r.samples),
        p95: toNumberOrNull(r.p95) ?? 0,
        avg: toNumberOrNull(r.avg) ?? 0,
        good: toNumberOrZero(r.good),
        needs_improvement: toNumberOrZero(r.needs_improvement),
        poor: toNumberOrZero(r.poor),
      })),
    };
  }
}

/** duration 汇总行 → 稳定 JSON 结构（percentile_cont 返回字符串或 null） */
function toDurationSummary(row: Record<string, unknown> | undefined): {
  p95Ms: number | null;
  avgMs: number | null;
  samples: number;
  exceeded: number;
} {
  if (!row) {
    return { p95Ms: null, avgMs: null, samples: 0, exceeded: 0 };
  }
  return {
    p95Ms: toNumberOrNull(row.p95),
    avgMs: toNumberOrNull(row.avg),
    samples: toNumberOrZero(row.samples),
    exceeded: toNumberOrZero(row.exceeded),
  };
}

function toNumberOrNull(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function toNumberOrZero(v: unknown): number {
  return toNumberOrNull(v) ?? 0;
}

/** 概览响应结构（供 Controller/Swagger 复用） */
export interface MetricsOverview {
  windowHours: number;
  routeLoad: { p95Ms: number | null; avgMs: number | null; samples: number; exceeded: number };
  apiTiming: { p95Ms: number | null; avgMs: number | null; samples: number; exceeded: number };
  slowRoutes: Array<{
    pathname: string;
    samples: number;
    avg_ms: number;
    p95_ms: number;
    exceeded_count: number;
  }>;
  webVitals: Array<{
    name: string;
    samples: number;
    p95: number;
    avg: number;
    good: number;
    needs_improvement: number;
    poor: number;
  }>;
}
