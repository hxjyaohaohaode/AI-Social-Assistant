﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Unique,
} from 'typeorm';

@Entity('collected_contents')
@Unique('UQ_platform_content', ['platform', 'platformContentId'])
export class CollectedContentEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'task_id', type: 'varchar' })
  taskId: string;

  @Column({ type: 'varchar' })
  platform: string;

  @Column({ name: 'platform_content_id', type: 'varchar' })
  platformContentId: string;

  @Column({ name: 'author_id', type: 'varchar', nullable: true })
  authorId: string;

  @Column({ name: 'author_name', type: 'varchar', nullable: true })
  authorName: string;

  @Column({ name: 'author_avatar', type: 'text', nullable: true })
  authorAvatar: string;

  @Column({ type: 'text', nullable: true })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string;

  @Column({ name: 'cover_url', type: 'text', nullable: true })
  coverUrl: string;

  @Column({ name: 'media_urls', type: 'simple-array', nullable: true })
  mediaUrls: string[];

  @Column({ name: 'media_type', type: 'varchar', nullable: true })
  mediaType: 'image' | 'video' | 'mixed';

  @Column({ nullable: true })
  duration: number;

  @Column({ type: 'simple-json', default: '{}' })
  metrics: Record<string, unknown>;

  @Column({ type: 'simple-array', nullable: true })
  tags: string[];

  @Column({ type: 'simple-array', nullable: true })
  topics: string[];

  @Column({ name: 'publish_time', nullable: true, type: 'timestamp' })
  publishTime: Date;

  @CreateDateColumn({ name: 'collected_at' })
  collectedAt: Date;
}
