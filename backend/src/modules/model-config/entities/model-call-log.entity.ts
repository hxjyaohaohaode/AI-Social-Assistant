﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿/**
 * 模型调用日志实体
 *
 * 设计意图：
 *   记录每次 AI 调用的完整信息，包括 Provider、模型、参数、Token 用量、
 *   耗时、成本、状态等。供成本看板（CostDashboardService）聚合分析，
 *   以及调用日志查询（CallLogService）使用。
 *
 * 索引策略：
 *   - provider + createdAt：按 Provider 查询历史调用
 *   - model + createdAt：按模型查询调用历史
 *   - userId + createdAt：按用户查询调用历史
 *
 * 信息时效：截至 2026-07-15
 */
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

/** 调用状态 */
export type CallStatus = 'success' | 'failed' | 'timeout';

/** 调用参数快照 */
export interface CallParameters {
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  systemPrompt?: string;
}

@Entity('model_call_logs')
export class ModelCallLogEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  @Index()
  provider: string;

  @Column()
  @Index()
  model: string;

  @Column({ name: 'task_type' })
  @Index()
  taskType: string;

  @Column({ name: 'user_id', type: 'varchar', nullable: true })
  @Index()
  userId: string;

  @Column({ type: 'simple-json', default: '{}' })
  parameters: CallParameters;

  @Column({ name: 'prompt_tokens', default: 0, type: 'int' })
  promptTokens: number;

  @Column({ name: 'completion_tokens', default: 0, type: 'int' })
  completionTokens: number;

  @Column({ name: 'total_tokens', default: 0, type: 'int' })
  totalTokens: number;

  /** 调用耗时（毫秒） */
  @Column({ default: 0, type: 'int' })
  duration: number;

  /** 调用成本（元），精度 6 位小数 */
  @Column({ type: 'real', default: 0 })
  cost: number;

  @Column({ default: 'success' })
  @Index()
  status: CallStatus;

  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage: string;

  /** 请求追踪 ID，用于关联上下游日志 */
  @Column({ name: 'request_id', type: 'varchar', nullable: true })
  @Index()
  requestId: string;

  @CreateDateColumn({ name: 'created_at' })
  @Index()
  createdAt: Date;
}
