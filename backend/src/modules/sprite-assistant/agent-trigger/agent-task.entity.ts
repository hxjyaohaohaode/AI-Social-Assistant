import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    UpdateDateColumn,
    Index,
} from 'typeorm';

/**
 * 智能体任务实体（Task 4.3 loop→agent 方向）
 *
 * 设计意图：
 * - 闭环关键事件（review.rejected / publish.failed / conversion.converted）触发
 *   智能体任务时落一条可追溯的任务记录，执行结果回写本实体（completed/failed）
 * - ownerId 为任务归属（内容作者/线索 owner），供通知投递与后续审计；
 *   与 pending-execution/workflow-execution 的 owner 口径一致
 * - dedupeKey 幂等：同事件同资源的未决任务不重复创建（防事件风暴重复触发）
 * - payload 记录触发上下文（contentId/leadId/原因等），processor 据此执行
 *
 * 信息时效：截至 2026-08-14
 */
@Entity('sprite_agent_tasks')
@Index(['ownerId', 'status'])
@Index(['triggerEvent', 'createdAt'])
@Index(['dedupeKey'])
export class AgentTaskEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    /** 任务归属用户（触发对象：内容作者 / 线索 owner；系统触发时为 'system'） */
    @Column({ name: 'owner_id', type: 'varchar' })
    ownerId: string;

    /** 触发事件名（CLOSED_LOOP_AGENT_TRIGGERS 的 key，如 review.rejected） */
    @Column({ name: 'trigger_event', type: 'varchar' })
    triggerEvent: string;

    /** 智能体任务类型（映射产物，如 review_reject_revision_advisor） */
    @Column({ name: 'task_type', type: 'varchar' })
    taskType: string;

    /** 触发来源模块（review / publish / conversion-tracking） */
    @Column({ name: 'source_module', type: 'varchar' })
    sourceModule: string;

    /** 触发上下文（contentId/leadId/rejectReason/errorMessage 等） */
    @Column({ type: 'simple-json' })
    payload: Record<string, unknown>;

    /** 任务状态机：pending → running → completed / failed */
    @Column({ default: 'pending', type: 'varchar' })
    status: 'pending' | 'running' | 'completed' | 'failed';

    /** 执行结果（建议列表/诊断结论/提醒内容） */
    @Column({ type: 'simple-json', nullable: true })
    result: Record<string, unknown> | null;

    @Column({ name: 'error_message', type: 'text', nullable: true })
    errorMessage: string | null;

    /** 幂等键：`event:resourceId`（同资源未决任务去重） */
    @Column({ name: 'dedupe_key', type: 'varchar', nullable: true })
    dedupeKey: string | null;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at' })
    updatedAt: Date;
}