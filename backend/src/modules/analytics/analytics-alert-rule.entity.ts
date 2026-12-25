﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * 预警规则支持的指标类型
 */
export type AlertMetric =
  | 'engagement_rate'
  | 'views'
  | 'likes'
  | 'comments'
  | 'shares'
  | 'conversion_rate'
  | 'roi'
  | 'follower_count';

/**
 * 预警规则支持的比较运算符
 */
export type AlertOperator = 'gt' | 'lt' | 'gte' | 'lte' | 'drop' | 'spike';

/**
 * 效果预警规则实体
 * 定义各指标的阈值与触发条件，由定时任务周期性评估
 * 支撑 12 步闭环中「效果追踪」环节的异常预警能力
 */
@Entity('analytics_alert_rules')
export class AnalyticsAlertRuleEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** 规则名称 */
  @Column({ length: 100 })
  name: string;

  /** 监控指标 */
  @Column({ name: 'metric', type: 'varchar' })
  metric: AlertMetric;

  /** 比较运算符 */
  @Column({ name: 'operator', type: 'varchar' })
  operator: AlertOperator;

  /** 阈值（绝对值或百分比，drop/spike 时为百分比） */
  @Column({ type: 'float' })
  threshold: number;

  /** 对比时间窗口（小时），用于 drop/spike 检测 */
  @Column({ name: 'window_hours', type: 'int', default: 24 })
  windowHours: number;

  /** 目标平台（空表示全部平台） */
  @Column({ default: '' })
  platform: string;

  /** 是否启用 */
  @Column({ name: 'is_enabled', default: true, type: 'boolean' })
  isEnabled: boolean;

  /** 通知级别 */
  @Column({ name: 'severity', type: 'varchar', default: 'warning' })
  severity: 'info' | 'warning' | 'critical';

  /** 创建人 */
  @Column({ name: 'created_by', type: 'varchar', nullable: true })
  createdBy: string | null;

  /** 上次触发时间（防抖） */
  @Column({ name: 'last_triggered_at', type: 'timestamp', nullable: true })
  lastTriggeredAt: Date | null;

  /** 冷却时间（分钟），同一规则在冷却期内不重复触发 */
  @Column({ name: 'cooldown_minutes', type: 'int', default: 60 })
  cooldownMinutes: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
