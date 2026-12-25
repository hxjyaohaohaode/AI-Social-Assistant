import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  UpdateDateColumn,
} from 'typeorm';

/**
 * 内容统计数据实体。
 *
 * 2026-08-22 关系重构说明：
 * 历史上本实体通过 @OneToOne/@JoinColumn(content_id) 指向 contents.id(uuid)，
 * 但 content_id 列已统一为 varchar（与全库其余表口径一致，实体声明亦为 varchar），
 * 物理外键已在迁移 1787400001000 中移除。统计与内容的关联一律在应用层
 * 按 contentId 字符串进行（见 ContentService.attachStats）。
 */
@Entity('content_stats')
export class ContentStatEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'content_id', type: 'varchar', unique: true })
  contentId: string;

  @Column({ default: 0 })
  views: number;

  @Column({ default: 0 })
  likes: number;

  @Column({ default: 0 })
  comments: number;

  @Column({ default: 0 })
  shares: number;

  @Column({ default: 0 })
  saves: number;

  @Column({ name: 'engagement_rate', type: 'float', nullable: true })
  engagementRate: number;

  @Column({ name: 'completion_rate', type: 'float', nullable: true })
  completionRate: number;

  @Column({ name: 'last_collected_at', type: 'timestamp', nullable: true })
  lastCollectedAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
