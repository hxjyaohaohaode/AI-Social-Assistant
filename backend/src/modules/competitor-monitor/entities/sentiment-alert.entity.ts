import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

/**
 * 舆情预警实体 — 关键词监控与负面情绪检测的告警记录。
 *
 * 设计意图：
 *   1. alertType 三类预警：负面情绪（AI 检测）/ 提及量激增 / 关键词命中
 *   2. sentimentScore 范围 [-1, 1]，越接近 -1 越负面；null 表示非情绪类预警
 *   3. severity 三级：low / medium / high，决定通知优先级
 *   4. status 三态：unread（未读）→ handled（已处理）/ ignored（已忽略）
 *   5. triggeredAt/handledAt 分离：前者为发现时间，后者为处理时间，
 *      便于计算"平均响应时长"指标
 *
 * 信息时效：截至 2026-07-18
 */
export type AlertType =
  | 'negative_sentiment'
  | 'mention_spike'
  | 'keyword_match';

export type AlertSeverity = 'low' | 'medium' | 'high';

export type AlertStatus = 'unread' | 'handled' | 'ignored';

@Entity('sentiment_alerts')
@Index(['alertType', 'status'])
@Index(['platform', 'triggeredAt'])
@Index(['severity', 'status'])
export class SentimentAlertEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'alert_type', type: 'varchar' })
  alertType: AlertType;

  @Column({ type: 'varchar' })
  platform: string;

  /** 触发预警的来源内容 ID（评论 ID / 视频 ID 等） */
  @Column({ name: 'source_id', type: 'varchar', nullable: true })
  sourceId: string | null;

  @Column({ type: 'text' })
  content: string;

  /** 情感分 [-1, 1]，null 表示非情绪类预警（如 mention_spike） */
  @Column({ name: 'sentiment_score', type: 'float', nullable: true })
  sentimentScore: number | null;

  @Column({ type: 'varchar', default: 'low' })
  severity: AlertSeverity;

  @Column({ type: 'varchar', default: 'unread' })
  status: AlertStatus;

  @Column({ name: 'triggered_at', type: 'timestamp' })
  triggeredAt: Date;

  @Column({ name: 'handled_at', type: 'timestamp', nullable: true })
  handledAt: Date | null;

  @Column({ name: 'handled_by', type: 'varchar', nullable: true })
  handledBy: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
