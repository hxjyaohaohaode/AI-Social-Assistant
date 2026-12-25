﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  Index,
} from 'typeorm';
import { UserEntity } from '../../../database/entities/user.entity';
import { ContentStatEntity } from './content-stat.entity';
import { ContentReviewEntity } from './content-review.entity';

/**
 * 性能优化（2026-07-20）：
 *   - 状态字段索引：status 用于列表查询的常见筛选条件
 *   - 创建人索引：createdBy 用于按用户查询其创建的内容
 *   - 平台索引：platform 用于按平台筛选
 *   - 创建时间索引：createdAt 用于排序与日期范围查询
 *   - 复合索引（status, createdAt）：覆盖"按状态筛选并按时间倒序"的常见查询模式
 */
@Entity('contents')
@Index('IDX_content_status_created', ['status', 'createdAt'])
@Index('IDX_content_creator', ['createdBy'])
@Index('IDX_content_platform', ['platform'])
export class ContentEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  title: string;

  @Column({ type: 'text', nullable: true })
  body: string;

  @Column({ name: 'content_type' })
  contentType: 'article' | 'video' | 'image' | 'mixed';

  @Column({ default: 'draft' })
  status: 'draft' | 'pending_review' | 'published' | 'archived';

  @Column({ nullable: true })
  platform: string;

  @Column({ type: 'simple-array', nullable: true })
  hashtags: string[];

  @Column({ name: 'cover_text', type: 'varchar', nullable: true })
  coverText: string;

  @Column({ type: 'simple-json', default: '{}' })
  metadata: Record<string, unknown>;

  /**
   * 关联选题 ID（Task 4.1 主闭环：选题 → 创作跳显式引用列）
   * 设计意图：闭环各跳禁止同名巧合式关联，选题与内容的血缘
   * 必须落为可索引的外键语义列；nullable 兼容既有无选题来源的内容。
   */
  @Index()
  @Column({ name: 'topic_id', type: 'varchar', nullable: true })
  topicId: string | null;

  @Column({ name: 'created_by', type: 'varchar', nullable: true })
  createdBy: string;

  @ManyToOne(() => UserEntity)
  creator: UserEntity;

  @Column({ name: 'published_at', nullable: true, type: 'timestamp' })
  publishedAt: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  // 2026-08-22：stat 不再声明为关系（物理 FK 已移除，content_id 统一 varchar），
  // 由 ContentService.attachStats 在应用层挂载；保留为普通可选字段供平铺逻辑使用。
  stat?: ContentStatEntity;

  reviews: ContentReviewEntity[];
}
