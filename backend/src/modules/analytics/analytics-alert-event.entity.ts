﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
} from 'typeorm';

/**
 * 预警事件实体
 * 记录每次预警规则触发的详情，用于审计与复盘
 * 支撑 12 步闭环中「效果追踪」环节的预警留痕
 */
@Entity('analytics_alert_events')
export class AnalyticsAlertEventEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** 关联预警规则 ID */
  @Column({ name: 'rule_id', type: 'varchar' })
  ruleId: string;

  /** 规则名称快照 */
  @Column({ name: 'rule_name', length: 100, type: 'varchar' })
  ruleName: string;

  /** 监控指标快照 */
  @Column({ type: 'varchar' })
  metric: string;

  /** 触发时的实际值 */
  @Column({ name: 'actual_value', type: 'float' })
  actualValue: number;

  /** 规则阈值 */
  @Column({ type: 'float' })
  threshold: number;

  /** 严重级别 */
  @Column({ type: 'varchar' })
  severity: 'info' | 'warning' | 'critical';

  /** 关联平台 */
  @Column({ default: '' })
  platform: string;

  /** 关联内容 ID（如有） */
  @Column({ name: 'content_id', type: 'varchar', nullable: true })
  contentId: string | null;

  /** 预警描述 */
  @Column({ type: 'text' })
  message: string;

  /** 是否已处理 */
  @Column({ name: 'is_resolved', default: false, type: 'boolean' })
  isResolved: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
