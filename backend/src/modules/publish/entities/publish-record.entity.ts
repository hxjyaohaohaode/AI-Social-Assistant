import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * 发布记录实体。
 *
 * 2026-08-22 幽灵列清理说明：
 * 历史上本实体声明了 @ManyToOne content/account 关系，其默认连接列指向
 * synchronize 残留的 "contentId"/"accountId" uuid 幽灵列（业务从不写入，
 * 迁移 1787400030000 已删除）。content/account 的关联一律在应用层按
 * content_id/account_id(varchar) 显式 ::text join 完成
 * （见 PublishService.getRecords / FeedbackLoopService）。
 */
@Entity('publish_records')
export class PublishRecordEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'content_id', type: 'varchar' })
  contentId: string;

  @Column()
  platform: string;

  @Column({ name: 'account_id', type: 'varchar', nullable: true })
  accountId: string;

  @Column({ name: 'platform_post_id', type: 'varchar', nullable: true })
  platformPostId: string;

  @Column({ name: 'platform_post_url', type: 'text', nullable: true })
  platformPostUrl: string;

  @Column({ default: 'pending' })
  status: 'pending' | 'queued' | 'scheduled' | 'publishing' | 'published' | 'failed' | 'under_review';

  @Column({ name: 'created_by', type: 'varchar', nullable: true })
  createdBy: string;

  @Column({ name: 'scheduled_at', nullable: true, type: 'timestamp' })
  scheduledAt: Date;

  @Column({ name: 'published_at', nullable: true, type: 'timestamp' })
  publishedAt: Date;

  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage: string;

  @Column({ name: 'retry_count', default: 0 })
  retryCount: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
