﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    UpdateDateColumn,
    Index,
} from 'typeorm';

/**
 * 工作流任务实体（LangGraph 编排）
 *
 * 设计意图：
 * - nodes 字段持久化节点状态机的快照（JSON 数组）
 * - 支持单步 / 全流程 / 暂停 / 恢复 / 取消
 * - currentNode 标记当前执行到的节点 id，便于断点续跑
 */
@Entity('sprite_workflows')
@Index(['userId', 'createdAt'])
export class SpriteWorkflowEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'user_id', type: 'varchar' })
    userId: string;

    @Column({ name: 'task_id', unique: true })
    @Index()
    taskId: string;

    @Column({ name: 'task_type' })
    taskType: string;

    @Column({ type: 'text' })
    input: string;

    @Column({ type: 'simple-json' })
    nodes: WorkflowNodeSnapshot[];

    @Column({ name: 'current_node', type: 'varchar', nullable: true })
    currentNode: string | null;

    @Column({ default: 'pending', type: 'varchar' })
    status: 'pending' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled';

    @Column({ name: 'error_message', type: 'text', nullable: true })
    errorMessage: string;

    @Column({ name: 'result', type: 'simple-json', nullable: true })
    result: Record<string, unknown>;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at' })
    updatedAt: Date;
}

export interface WorkflowNodeSnapshot {
    id: string;
    name: string;
    status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
    startedAt?: string;
    completedAt?: string;
    retries: number;
    output?: unknown;
    error?: string;
}
