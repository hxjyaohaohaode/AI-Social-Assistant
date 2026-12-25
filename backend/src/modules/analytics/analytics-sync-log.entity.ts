﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * 数据同步日志实体
 * 记录每次多平台数据拉取的执行情况，支撑定时与触发式同步策略的可观测性
 * 支撑 12 步闭环中「效果追踪」环节的数据采集链路
 */
@Entity('analytics_sync_logs')
export class AnalyticsSyncLogEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** 触发方式：scheduled（定时）/ triggered（手动触发）/ event（事件驱动） */
  @Column({
    name: 'trigger_type',
    type: 'varchar',
    default: 'scheduled',
  })
  triggerType: 'scheduled' | 'triggered' | 'event';

  /** 目标平台 */
  @Column({ default: '', type: 'varchar' })
  platform: string;

  /** 同步状态 */
  @Column({ default: 'running', type: 'varchar' })
  status: 'running' | 'success' | 'failed' | 'partial';

  /** 拉取的记录数 */
  @Column({ name: 'records_pulled', type: 'int', default: 0 })
  recordsPulled: number;

  /** 更新的记录数 */
  @Column({ name: 'records_updated', type: 'int', default: 0 })
  recordsUpdated: number;

  /** 失败的记录数 */
  @Column({ name: 'records_failed', type: 'int', default: 0 })
  recordsFailed: number;

  /** 错误信息（失败时填充） */
  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage: string | null;

  /** 同步开始时间 */
  @Column({ name: 'started_at', type: 'timestamp' })
  startedAt: Date;

  /** 同步结束时间 */
  @Column({ name: 'finished_at', type: 'timestamp', nullable: true })
  finishedAt: Date | null;

  /** 耗时（毫秒） */
  @Column({ name: 'duration_ms', type: 'int', default: 0 })
  durationMs: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
