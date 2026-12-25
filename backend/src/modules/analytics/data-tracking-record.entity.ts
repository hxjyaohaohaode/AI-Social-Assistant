import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

/**
 * 数据追踪记录实体
 *
 * 设计意图：
 *   与 content_stats（按内容聚合）不同，本实体按"发布事件"粒度记录数据，
 *   即每次发布到具体平台的具体账号都会创建一条追踪记录，
 *   支撑"发布 → 数据回传 → 选题优化"闭环链路的数据采集。
 *
 * 关键字段说明：
 *   - publishRecordId: 关联 publish_records 表，唯一标识一次发布事件
 *   - metrics: JSON 列存储各项指标，便于扩展（不同平台指标可能不同）
 *   - source: 标记数据来源
 *     - platform: 平台真实拉取数据（首选）
 *     - manual: 系统初始化的零值记录（发布时创建，待平台回传）
 *     - mock: [已废弃 P0-09] 历史伪造数据，聚合时显式过滤
 *
 * 支撑 12 步闭环中「效果追踪」环节的数据采集与回传
 */
@Entity('data_tracking_records')
export class DataTrackingRecordEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ name: 'publish_record_id', type: 'varchar' })
  publishRecordId: string;

  @Index()
  @Column({ name: 'content_id', type: 'varchar' })
  contentId: string;

  /** 内容标题冗余存储，避免查询时跨表 JOIN，提升数据中心列表渲染性能 */
  @Column({ name: 'content_title', type: 'varchar', nullable: true })
  contentTitle: string | null;

  @Index()
  @Column({ type: 'varchar' })
  platform: string;

  @Column({ name: 'account_id', type: 'varchar', nullable: true })
  accountId: string | null;

  /** 账号显示名冗余存储，用于数据中心直接展示，避免额外查询矩阵账号表 */
  @Column({ name: 'account_name', type: 'varchar', nullable: true })
  accountName: string | null;

  @Column({ name: 'platform_post_id', type: 'varchar', nullable: true })
  platformPostId: string | null;

  @Column({ name: 'published_at', type: 'timestamp' })
  publishedAt: Date;

  /**
   * 指标数据（JSON 列）
   * 包含：plays/likes/comments/shares/saves/followers
   * 使用 JSON 类型便于后续扩展更多指标维度
   */
  @Column({ type: 'simple-json', default: '{}' })
  metrics: {
    plays: number;
    likes: number;
    comments: number;
    shares: number;
    saves: number;
    followers: number;
  };

  /**
   * 数据来源
   * - platform: 平台真实拉取数据（首选）
   * - manual: 系统初始化零值或手动录入
   * - mock: [已废弃 P0-09] 历史伪造数据，仅用于向后兼容，聚合时过滤
   */
  @Column({ type: 'varchar', default: 'manual' })
  source: 'mock' | 'platform' | 'manual';

  @Column({ name: 'last_updated', type: 'timestamp' })
  lastUpdated: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
