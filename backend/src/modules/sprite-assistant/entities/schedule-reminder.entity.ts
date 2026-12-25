import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    Index,
} from 'typeorm';

/**
 * 日程提醒实体（Task 27）
 *
 * 设计意图：
 * - userId + dueAt 支持按用户与时间索引扫描
 * - priority 用于 AI 优化排序（high/medium/low）
 * - status 标记生命周期（pending/fired/completed/cancelled）
 * - relatedTaskId 关联业务任务（可选）
 * - notifyBefore 提前通知分钟数（如 5 表示提前 5 分钟）
 *
 * 信息时效：截至 2026-07-16
 */
@Entity('sprite_schedule_reminders')
@Index(['userId', 'dueAt'])
@Index(['userId', 'status'])
export class ScheduleReminderEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'user_id', type: 'varchar' })
    userId: string;

    @Column({ type: 'text' })
    title: string;

    @Column({ type: 'text', nullable: true })
    description: string;

    @Column({ name: 'due_at', type: 'timestamp' })
    dueAt: Date;

    @Column({ name: 'notify_before', type: 'integer', default: 0 })
    notifyBefore: number;

    @Column({ type: 'varchar', default: 'medium' })
    priority: 'high' | 'medium' | 'low';

    @Column({ type: 'varchar', default: 'pending' })
    status: 'pending' | 'fired' | 'completed' | 'cancelled';

    @Column({ name: 'related_task_id', type: 'varchar', nullable: true })
    relatedTaskId: string;

    @Column({ name: 'estimated_minutes', type: 'integer', nullable: true })
    estimatedMinutes: number;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;
}
