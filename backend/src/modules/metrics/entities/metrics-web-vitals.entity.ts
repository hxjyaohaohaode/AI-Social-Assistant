import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

/**
 * Web Vitals 指标实体（表 metrics_web_vitals）。
 *
 * 一行 = 一条 LCP/FID/CLS/FCP/TTFB/INP 采集。
 * 依据：前端 src/utils/performance-monitor.ts VitalMetric（web-vitals v4 回调转换）。
 * 迁移：src/database/migrations/1786702000000-AddMetricsTables.ts
 *
 * 信息时效：截至 2026-08-14（Task 2.3 / M-04）
 */
@Entity('metrics_web_vitals')
@Index('IDX_mwv_name_created_at', ['name', 'createdAt'])
@Index('IDX_mwv_pathname', ['pathname'])
@Index('IDX_mwv_created_at', ['createdAt'])
export class MetricsWebVitalsEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** 指标名（web-vitals v4 六项） */
  @Column({ type: 'varchar', length: 8 })
  name: 'LCP' | 'FID' | 'CLS' | 'FCP' | 'TTFB' | 'INP';

  /** 指标值（毫秒；CLS 为无量纲小数） */
  @Column({ type: 'double precision' })
  value: number;

  /** 评分等级 */
  @Column({ type: 'varchar', length: 24 })
  rating: 'good' | 'needs-improvement' | 'poor';

  /** web-vitals 库生成的采集唯一标识 */
  @Column({ name: 'metric_id', type: 'varchar', length: 64 })
  metricId: string;

  /** 采集时页面路径 */
  @Column({ type: 'varchar', length: 512 })
  pathname: string;

  /** 视口宽（px，可空） */
  @Column({ name: 'viewport_width', type: 'int', nullable: true })
  viewportWidth: number | null;

  /** 视口高（px，可空） */
  @Column({ name: 'viewport_height', type: 'int', nullable: true })
  viewportHeight: number | null;

  /** 客户端时间戳（epoch ms） */
  @Column({ name: 'client_timestamp', type: 'bigint' })
  clientTimestamp: number;

  /** 浏览器 User-Agent */
  @Column({ name: 'user_agent', type: 'varchar', length: 512 })
  userAgent: string;

  /** 上报者用户 ID */
  @Column({ name: 'reported_by', type: 'varchar', length: 36, nullable: true })
  reportedBy: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
