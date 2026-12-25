import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';
import { FallbackLayer } from './fallback-strategy.types';

/**
 * 兜底事件状态。
 * - triggered: 降级触发（主链路失败、由兜底通道承接，或层进入熔断 OPEN）
 * - recovered: 降级恢复（半开探测主链路成功，链路回到 CLOSED）
 * - failed:    全链失败（主链路与全部兜底通道均失败，需告警）
 */
export type FallbackEventStatus = 'triggered' | 'recovered' | 'failed';

/**
 * 统一兜底事件实体 — fallback_events 表（deep-harden-fallback-matrix Wave 4 / Task 3.1）。
 *
 * 设计意图：
 *   1. 收编散落的降级事件（cookie_events 的 fallback_triggered/fallback_recovered、
 *      spawn 降级追踪），形成跨 8 层统一可查询的事件流
 *   2. startedAt/recoveredAt 配对还原一次降级周期的完整时长
 *   3. resourceId/traceId 支持按业务资源与调用链聚合排查
 *
 * 与 cookie_events 的关系：本表只记录"矩阵层"事件（层/通道粒度），
 * cookie-bridge 明细事件仍落 cookie_events；3.2 收编时双写过渡。
 *
 * 信息时效：截至 2026-08-14
 */
@Entity('fallback_events')
@Index('IDX_fe_layer_created_at', ['layer', 'createdAt'])
@Index('IDX_fe_resource_id', ['resourceId'])
@Index('IDX_fe_status', ['status'])
export class FallbackEventEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** 兜底矩阵层（8 层枚举值） */
  @Column({ type: 'varchar' })
  layer: FallbackLayer;

  /** 主链路通道名（如 'oauth_api'） */
  @Column({ type: 'varchar' })
  channel: string;

  /** 实际承接的兜底通道名（triggered 时记录；主链路事件为 null） */
  @Column({ name: 'fallback_channel', type: 'varchar', nullable: true })
  fallbackChannel: string | null;

  /** 触发/恢复/失败原因（人类可读，含最后错误摘要） */
  @Column({ type: 'varchar' })
  reason: string;

  /** 事件状态 */
  @Column({ type: 'varchar' })
  status: FallbackEventStatus;

  /** 关联资源 ID（发布任务/账号等，可空） */
  @Column({ name: 'resource_id', type: 'varchar', nullable: true })
  resourceId: string | null;

  /** 链路追踪 ID（可空） */
  @Column({ name: 'trace_id', type: 'varchar', nullable: true })
  traceId: string | null;

  /** 降级周期开始时间 */
  @Column({ name: 'started_at', type: 'timestamp' })
  startedAt: Date;

  /** 降级恢复时间（仅 recovered 事件有值） */
  @Column({ name: 'recovered_at', type: 'timestamp', nullable: true })
  recoveredAt: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
