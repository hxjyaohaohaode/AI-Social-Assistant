import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

/**
 * 发布任务来源枚举。
 * - oauth: OAuth 主链路发布
 * - cookie: Cookie 自动化降级发布
 * - cookie_only: OAuth 不支持，直接走 Cookie
 */
export type PublishSource = 'oauth' | 'cookie' | 'cookie_only';

/**
 * 发布任务状态枚举（与 Python 子系统 TaskStatus 一致）。
 */
export type PublishStatus =
  | 'pending'
  | 'running'
  | 'success'
  | 'failed'
  | 'timeout'
  | 'retrying';

/**
 * Cookie 自动化子系统 - 发布记录实体。
 *
 * 设计意图：
 *   - 双源数据存储：同一发布任务同时记录 OAuth 与 Cookie 的发布结果
 *   - 用于事后数据校准与降级事件追踪
 *   - platform_content_id 由 OAuth 或 Cookie 发布返回
 *
 * 信息时效: 截至 2026-07-27
 */
@Entity('cookie_publish_records')
@Index('IDX_cpr_task_id', ['taskId'])
@Index('IDX_cpr_platform_account', ['platform', 'accountName'])
@Index('IDX_cpr_status', ['status'])
@Index('IDX_cpr_scheduled_at', ['scheduledAt'])
@Index('IDX_cpr_published_at', ['publishedAt'])
export class PublishRecordEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'task_id', type: 'varchar', unique: true })
  taskId: string;

  @Column({ type: 'varchar' })
  platform: 'douyin' | 'xiaohongshu' | 'wechat_channel';

  @Column({ name: 'account_name', type: 'varchar' })
  accountName: string;

  @Column({ name: 'platform_account_id', type: 'varchar', nullable: true })
  platformAccountId: string | null;

  @Column({ name: 'content_id', type: 'varchar', nullable: true })
  contentId: string | null;

  @Column({ name: 'video_path', type: 'text' })
  videoPath: string;

  @Column({ type: 'text' })
  title: string;

  @Column({ type: 'simple-json', nullable: true })
  tags: string[] | null;

  @Column({ name: 'scheduled_at', type: 'timestamp', nullable: true })
  scheduledAt: Date | null;

  @Column({ name: 'group_id', type: 'varchar', nullable: true })
  groupId: string | null;

  @Column({ type: 'varchar', default: 'pending' })
  status: PublishStatus;

  @Column({ name: 'publish_source', type: 'varchar', default: 'oauth' })
  publishSource: PublishSource;

  @Column({ name: 'platform_content_id', type: 'varchar', nullable: true })
  platformContentId: string | null;

  @Column({ name: 'platform_content_url', type: 'text', nullable: true })
  platformContentUrl: string | null;

  @Column({ name: 'duration_ms', type: 'int', nullable: true })
  durationMs: number | null;

  @Column({ name: 'published_at', type: 'timestamp', nullable: true })
  publishedAt: Date | null;

  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage: string | null;

  @Column({ name: 'retry_count', type: 'int', default: 0 })
  retryCount: number;

  @Column({ name: 'oauth_result', type: 'simple-json', nullable: true })
  oauthResult: {
    success: boolean;
    platformContentId?: string;
    error?: string;
    durationMs?: number;
  } | null;

  @Column({ name: 'cookie_result', type: 'simple-json', nullable: true })
  cookieResult: {
    success: boolean;
    platformContentId?: string;
    error?: string;
    durationMs?: number;
  } | null;

  @Column({ type: 'simple-json', default: '{}' })
  metadata: Record<string, unknown>;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
