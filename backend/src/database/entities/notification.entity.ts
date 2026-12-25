﻿﻿﻿﻿﻿﻿﻿﻿﻿import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn } from 'typeorm';

@Entity('notifications')
export class NotificationEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id', type: 'varchar' })
  userId: string;

  @Column({ type: 'varchar' })
  type: string;

  @Column({ nullable: true, type: 'varchar' })
  title: string;

  @Column({ type: 'text', nullable: true })
  body: string;

  @Column({ type: 'simple-json', nullable: true })
  data: Record<string, unknown>;

  @Column({ name: 'is_read', default: false, type: 'boolean' })
  isRead: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
