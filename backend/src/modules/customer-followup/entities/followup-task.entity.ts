import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    UpdateDateColumn,
    Index,
} from 'typeorm';

/**
 * 跟进任务状态枚举
 * pending: 待处理 / in_progress: 进行中 / completed: 已完成 / cancelled: 已取消
 */
export type FollowupStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled';

/**
 * 跟进优先级
 */
export type FollowupPriority = 'low' | 'medium' | 'high' | 'urgent';

/**
 * 跟进任务实体
 *
 * 设计意图：
 *   承载客户跟进任务的全生命周期：创建 → 分配 → 进行中 → 完成 / 取消。
 *   与 follow-up 模块的 FollowUpTaskEntity 区别：
 *   - 本实体面向 CustomerEntity（已建立联系客户），可独立于 lead 存在
 *   - 字段更聚焦任务本身：title / description / dueDate / assignedTo
 *   - 状态机更简洁（pending / in_progress / completed / cancelled）
 *
 * 信息时效：截至 2026-07-15
 */
@Entity('cf_followup_tasks')
export class FollowupTaskEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    /** 关联线索 ID（可空，独立客户场景下为 null） */
    @Index()
    @Column({ name: 'lead_id', type: 'varchar', nullable: true })
    leadId: string | null;

    /** 关联客户 ID（可空，纯线索场景下为 null） */
    @Index()
    @Column({ name: 'customer_id', type: 'varchar', nullable: true })
    customerId: string | null;

    /** 任务标题 */
    @Column({ type: 'varchar', length: 200 })
    title: string;

    /** 任务描述（详细说明跟进要点） */
    @Column({ type: 'text', nullable: true })
    description: string | null;

    /** 计划完成时间 */
    @Index()
    @Column({ name: 'due_date', type: 'timestamp', nullable: true })
    dueDate: Date | null;

    /** 优先级：low / medium / high / urgent */
    @Index()
    @Column({ default: 'medium', type: 'varchar', length: 16 })
    priority: FollowupPriority;

    /** 任务状态 */
    @Index()
    @Column({ default: 'pending', type: 'varchar', length: 16 })
    status: FollowupStatus;

    /** 分配给的团队成员 ID */
    @Index()
    @Column({ name: 'assigned_to', type: 'varchar', length: 64, nullable: true })
    assignedTo: string | null;

    /** AI 生成的话术（调用 generateScript 后写入） */
    @Column({ name: 'ai_script', type: 'text', nullable: true })
    aiScript: string | null;

    /** 实际使用的话术 */
    @Column({ name: 'actual_script', type: 'text', nullable: true })
    actualScript: string | null;

    /** 完成时间 */
    @Column({ name: 'completed_at', type: 'timestamp', nullable: true })
    completedAt: Date | null;

    /** 跟进备注 */
    @Column({ type: 'text', nullable: true })
    notes: string | null;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at' })
    updatedAt: Date;
}
