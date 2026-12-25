import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

/**
 * Cookie 事件类型枚举。
 * - login_qr_generated: 扫码登录二维码已生成
 * - login_success: 登录成功
 * - login_failed: 登录失败
 * - login_expired: 登录已过期
 * - cookie_check_valid: Cookie 检测有效
 * - cookie_check_invalid: Cookie 检测无效
 * - publish_started: 发布任务开始
 * - publish_success: 发布成功
 * - publish_failed: 发布失败
 * - publish_timeout: 发布超时
 * - crawl_started: 爬取任务开始
 * - crawl_success: 爬取成功
 * - crawl_failed: 爬取失败
 * - calibration_divergent: 校准发现数据差异
 * - calibration_both_failed: 校准双源均失败
 * - account_rotated: 账号轮换触发
 * - fallback_triggered: 降级触发
 * - fallback_recovered: 降级恢复
 */
export type CookieEventType =
  | 'login_qr_generated'
  | 'login_success'
  | 'login_failed'
  | 'login_expired'
  | 'cookie_check_valid'
  | 'cookie_check_invalid'
  | 'publish_started'
  | 'publish_success'
  | 'publish_failed'
  | 'publish_timeout'
  | 'crawl_started'
  | 'crawl_success'
  | 'crawl_failed'
  | 'calibration_divergent'
  | 'calibration_both_failed'
  | 'account_rotated'
  | 'fallback_triggered'
  | 'fallback_recovered';

/**
 * 事件严重级别。
 * - info: 信息（如登录成功、检测有效）
 * - warning: 警告（如检测无效、账号轮换）
 * - error: 错误（如发布失败、爬取失败）
 * - critical: 严重（如降级触发、双源失败）
 */
export type EventSeverity = 'info' | 'warning' | 'error' | 'critical';

/**
 * Cookie 自动化子系统 - 事件日志实体。
 *
 * 设计意图：
 *   - 统一记录 Cookie 子系统的所有关键事件，便于审计与排查
 *   - 通过 webhook 从 Python 子系统同步到 NestJS（Python 端是事件源）
 *   - severity 字段用于前端筛选与告警分级
 *
 * 与 Python 子系统的 cookie_events 表结构一致。
 *
 * 信息时效: 截至 2026-07-27
 */
@Entity('cookie_events')
@Index('IDX_ce_event_type', ['eventType'])
@Index('IDX_ce_severity', ['severity'])
@Index('IDX_ce_platform_account', ['platform', 'accountName'])
@Index('IDX_ce_task_id', ['taskId'])
@Index('IDX_ce_occurred_at', ['occurredAt'])
export class CookieEventEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'event_type', type: 'varchar' })
  eventType: CookieEventType;

  @Column({ type: 'varchar', default: 'info' })
  severity: EventSeverity;

  @Column({ type: 'varchar' })
  platform: 'douyin' | 'xiaohongshu' | 'wechat_channel';

  @Column({ name: 'account_name', type: 'varchar', nullable: true })
  accountName: string | null;

  /**
   * 关联的任务 ID（发布/爬取/校准任务）。
   */
  @Column({ name: 'task_id', type: 'varchar', nullable: true })
  taskId: string | null;

  /**
   * 关联的发布记录 ID（若事件与发布相关）。
   */
  @Column({ name: 'publish_record_id', type: 'varchar', nullable: true })
  publishRecordId: string | null;

  /**
   * 事件标题（前端展示用）。
   */
  @Column({ type: 'varchar' })
  title: string;

  /**
   * 事件详情（多语言文案，前端按需展示）。
   */
  @Column({ type: 'text' })
  detail: string;

  /**
   * 事件元数据（如错误堆栈、平台返回的原始响应等）。
   */
  @Column({ type: 'simple-json', nullable: true })
  metadata: Record<string, unknown> | null;

  /**
   * 事件发生时间（Python 子系统时间，可能与 createdAt 不同）。
   */
  @Column({ name: 'occurred_at', type: 'timestamp' })
  occurredAt: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
