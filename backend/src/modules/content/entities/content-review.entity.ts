﻿﻿﻿﻿﻿﻿﻿import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
} from 'typeorm';

@Entity('content_reviews')
export class ContentReviewEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'content_id', type: 'varchar' })
  contentId: string;

  @Column({ name: 'review_type', type: 'varchar' })
  reviewType: 'auto' | 'manual';

  @Column({ nullable: true, type: 'varchar' })
  platform: string;

  @Column({ name: 'check_result', type: 'simple-json' })
  checkResult: Record<string, unknown>;

  @Column({ name: 'reviewed_by', type: 'varchar', nullable: true })
  reviewedBy: string;

  @CreateDateColumn({ name: 'reviewed_at' })
  reviewedAt: Date;
}
