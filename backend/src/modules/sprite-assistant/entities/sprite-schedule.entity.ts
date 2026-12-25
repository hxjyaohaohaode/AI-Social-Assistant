﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    Index,
} from 'typeorm';

/**
 * 智能助手日程提醒实体
 *
 * 设计意图：
 * - 用户对话中提到的待办 / 提醒，由助手抽取后写入此表
 * - completed 字段标记是否已执行；executeAt 为触发时间
 * - 由 SchedulerModule 的 cron 任务扫描 executeAt 到达的记录并触发通知
 */
@Entity('sprite_schedules')
@Index(['userId', 'executeAt'])
@Index(['userId', 'completed'])
export class SpriteScheduleEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'user_id', type: 'varchar' })
    userId: string;

    @Column({ type: 'text' })
    task: string;

    @Column({ name: 'execute_at', type: 'timestamp' })
    executeAt: Date;

    @Column({ default: false, type: 'boolean' })
    completed: boolean;

    @Column({ name: 'completed_at', nullable: true, type: 'timestamp' })
    completedAt: Date;

    @Column({ name: 'source_session', type: 'varchar', nullable: true })
    sourceSession: string;

    @Column({ type: 'simple-json', nullable: true })
    metadata: Record<string, unknown>;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;
}
