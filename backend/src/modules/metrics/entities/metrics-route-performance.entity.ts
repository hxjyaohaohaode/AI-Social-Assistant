import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

/**
 * 路由性能指标实体（表 metrics_route_performance）。
 *
 * 一行 = 一条 route_load 或 api_timing 指标（前端批量上报后按行展开落库）。
 * 依据：前端 src/utils/route-performance.ts PerformanceMetric 联合类型。
 * 迁移：src/database/migrations/1786702000000-AddMetricsTables.ts（synchronize:false 禁止自动建表）
 *
 * 信息时效：截至 2026-08-14（Task 2.3 / M-04）
 */
@Entity('metrics_route_performance')
@Index('IDX_mrp_type_created_at', ['metricType', 'createdAt'])
@Index('IDX_mrp_pathname', ['pathname'])
@Index('IDX_mrp_reported_by', ['reportedBy'])
@Index('IDX_mrp_created_at', ['createdAt'])
export class MetricsRoutePerformanceEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** 指标类型：路由加载 / API 请求耗时 */
  @Column({ name: 'metric_type', type: 'varchar', length: 16 })
  metricType: 'route_load' | 'api_timing';

  /** 路由路径（metric_type=route_load） */
  @Column({ type: 'varchar', length: 512, nullable: true })
  pathname: string | null;

  /** 请求 URL（metric_type=api_timing） */
  @Column({ type: 'varchar', length: 1024, nullable: true })
  url: string | null;

  /** HTTP 方法（metric_type=api_timing） */
  @Column({ type: 'varchar', length: 10, nullable: true })
  method: string | null;

  /** HTTP 状态码（metric_type=api_timing） */
  @Column({ type: 'int', nullable: true })
  status: number | null;

  /** 时长（毫秒，小数保留） */
  @Column({ name: 'duration_ms', type: 'double precision' })
  durationMs: number;

  /** 是否超过前端阈值 */
  @Column({ type: 'boolean' })
  exceeded: boolean;

  /** 客户端时间戳（epoch ms） */
  @Column({ name: 'client_timestamp', type: 'bigint' })
  clientTimestamp: number;

  /** 浏览器 User-Agent（XssSanitizerInterceptor 已做实体编码） */
  @Column({ name: 'user_agent', type: 'varchar', length: 512 })
  userAgent: string;

  /** 上报者用户 ID（来自 access_token cookie 解析，可空便于匿名容错——当前鉴权必填） */
  @Column({ name: 'reported_by', type: 'varchar', length: 36, nullable: true })
  reportedBy: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
