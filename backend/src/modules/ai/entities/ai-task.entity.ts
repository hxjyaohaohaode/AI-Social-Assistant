﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
} from 'typeorm';
import { UserEntity } from '../../../database/entities/user.entity';

@Entity('ai_tasks')
export class AiTaskEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'task_type' })
  taskType: 'copywriting' | 'image_generation' | 'video_generation' | 'video_pipeline';

  @Column({ nullable: true })
  provider: string;

  @Column({ nullable: true })
  model: string;

  @Column({ name: 'input_params', type: 'simple-json' })
  inputParams: Record<string, unknown>;

  @Column({ name: 'output_result', type: 'simple-json', nullable: true })
  outputResult: Record<string, unknown>;

  @Column({ default: 'pending' })
  status: 'pending' | 'submitted' | 'processing' | 'completed' | 'failed';

  @Column({ default: 0 })
  progress: number;

  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage: string;

  @Column({ type: 'real', default: 0 })
  cost: number;

  @Column({ name: 'created_by', type: 'varchar', nullable: true })
  createdBy: string;

  @ManyToOne(() => UserEntity)
  creator: UserEntity;

  @Column({ name: 'started_at', nullable: true, type: 'timestamp' })
  startedAt: Date;

  @Column({ name: 'completed_at', nullable: true, type: 'timestamp' })
  completedAt: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
