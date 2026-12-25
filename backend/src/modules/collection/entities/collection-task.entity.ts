﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
} from 'typeorm';
import { UserEntity } from '../../../database/entities/user.entity';

@Entity('collection_tasks')
export class CollectionTaskEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  name: string;

  @Column()
  platform: 'douyin' | 'xiaohongshu' | 'wechat_channel';

  @Column({ name: 'task_type' })
  taskType: 'keyword' | 'account' | 'topic' | 'hot_search';

  @Column({ type: 'simple-json' })
  config: Record<string, unknown>;

  @Column({ name: 'coze_workflow_id', type: 'varchar', nullable: true })
  cozeWorkflowId: string;

  @Column({ name: 'schedule_cron', type: 'varchar', nullable: true })
  scheduleCron: string;

  @Column({ name: 'is_enabled', default: true, type: 'boolean' })
  isEnabled: boolean;

  @Column({ name: 'last_run_at', nullable: true, type: 'timestamp' })
  lastRunAt: Date;

  @Column({ name: 'next_run_at', nullable: true, type: 'timestamp' })
  nextRunAt: Date;

  @Column({ name: 'created_by', type: 'varchar', nullable: true })
  createdBy: string;

  @ManyToOne(() => UserEntity)
  creator: UserEntity;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
