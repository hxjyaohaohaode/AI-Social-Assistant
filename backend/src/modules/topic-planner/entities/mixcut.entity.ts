import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn } from 'typeorm';

/**
 * 混剪任务实体
 *
 * 设计意图：
 *   原属 mixcut 模块，现已合并到 topic-planner 作为"内容创作工具"。
 *   承载 AI 智能混剪任务的输入参数、进度状态和最终结果（含视频列表与分镜计划）。
 *   通过 userId 与用户关联，支持查询用户的历史混剪任务。
 */
@Entity('mixcut_tasks')
export class MixcutTaskEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id', type: 'varchar' })
  userId: string;

  @Column('simple-array')
  assetIds: string[];

  @Column({ type: 'varchar' })
  platform: string;

  @Column({ type: 'varchar' })
  style: string;

  @Column({ default: 5, type: 'int' })
  count: number;

  @Column({ name: 'duration_min', default: 15, type: 'int' })
  durationMin: number;

  @Column({ name: 'duration_max', default: 60, type: 'int' })
  durationMax: number;

  @Column({ default: 0, type: 'int' })
  progress: number;

  @Column({ default: 'queued', type: 'varchar' })
  status: 'queued' | 'processing' | 'completed' | 'failed';

  @Column({ type: 'simple-json', nullable: true })
  result: Record<string, unknown>;

  @Column({ name: 'error_message', type: 'varchar', nullable: true })
  errorMessage: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
