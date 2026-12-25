import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

/**
 * 校准状态枚举。
 * - consistent: OAuth 与 Cookie 数据一致（差异 < 阈值）
 * - divergent: 数据差异超阈值，已告警
 * - oauth_only: 仅 OAuth 数据可用（Cookie 拉取失败）
 * - cookie_only: 仅 Cookie 数据可用（OAuth 拉取失败）
 * - both_failed: 双源均失败
 */
export type CalibrationStatus =
  | 'consistent'
  | 'divergent'
  | 'oauth_only'
  | 'cookie_only'
  | 'both_failed';

/**
 * Cookie 自动化子系统 - 数据校准记录实体。
 *
 * 设计意图：
 *   - 记录每次 OAuth vs Cookie 数据校准的结果
 *   - 用于事后审计、差异分析、告警追踪
 *   - 不直接修改 data_snapshots 表，仅记录校准决策与差异快照
 *
 * 校准触发频率：
 *   - 高频：发布后 24h 内每小时一次
 *   - 低频：发布 24h 后每日一次
 *
 * 差异阈值：默认 20%（可配置），超过则触发告警
 *
 * 信息时效: 截至 2026-07-27
 */
@Entity('cookie_calibrations')
@Index('IDX_cc_publish_record_id', ['publishRecordId'])
@Index('IDX_cc_platform_account', ['platform', 'accountName'])
@Index('IDX_cc_status', ['status'])
@Index('IDX_cc_calibrated_at', ['calibratedAt'])
export class CalibrationRecordEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /**
   * 关联的发布记录 ID（cookie_publish_records.id）。
   */
  @Column({ name: 'publish_record_id', type: 'varchar' })
  publishRecordId: string;

  /**
   * 关联的平台内容 ID（用于跨表查询）。
   */
  @Column({ name: 'platform_content_id', type: 'varchar', nullable: true })
  platformContentId: string | null;

  @Column({ type: 'varchar' })
  platform: 'douyin' | 'xiaohongshu' | 'wechat_channel';

  @Column({ name: 'account_name', type: 'varchar' })
  accountName: string;

  @Column({
    type: 'varchar',
    default: 'consistent',
  })
  status: CalibrationStatus;

  /**
   * OAuth 拉取的数据快照（JSON）。
   * 字段：view_count, like_count, comment_count, share_count, etc.
   */
  @Column({ name: 'oauth_data', type: 'simple-json', nullable: true })
  oauthData: Record<string, number> | null;

  /**
   * Cookie 拉取的数据快照（JSON）。
   */
  @Column({ name: 'cookie_data', type: 'simple-json', nullable: true })
  cookieData: Record<string, number> | null;

  /**
   * 差异详情（按字段计算）。
   * 例：{ view_count: { oauth: 1000, cookie: 1200, diff_pct: 20 } }
   */
  @Column({ name: 'diff_details', type: 'simple-json', nullable: true })
  diffDetails: Record<
    string,
    { oauth: number; cookie: number; diff_pct: number }
  > | null;

  /**
   * 最大差异百分比（用于快速判断是否超阈值）。
   */
  @Column({ name: 'max_diff_pct', type: 'decimal', precision: 10, scale: 2, default: 0 })
  maxDiffPct: number;

  /**
   * 使用的差异阈值（百分比，本次校准生效的阈值）。
   */
  @Column({ name: 'diff_threshold', type: 'decimal', precision: 10, scale: 2, default: 20 })
  diffThreshold: number;

  /**
   * 是否已触发告警。
   */
  @Column({ name: 'alert_triggered', type: 'boolean', default: false })
  alertTriggered: boolean;

  /**
   * 告警 ID（若触发告警，关联 notifications 表）。
   */
  @Column({ name: 'alert_id', type: 'varchar', nullable: true })
  alertId: string | null;

  /**
   * 校准耗时（毫秒）。
   */
  @Column({ name: 'duration_ms', type: 'int', nullable: true })
  durationMs: number | null;

  /**
   * 校准错误信息（status=both_failed 时填充）。
   */
  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage: string | null;

  /**
   * 校准发生时间（业务时间，可能与 createdAt 不同）。
   */
  @Column({ name: 'calibrated_at', type: 'timestamp' })
  calibratedAt: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
