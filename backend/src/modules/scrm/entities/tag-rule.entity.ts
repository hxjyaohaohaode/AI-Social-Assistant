import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    UpdateDateColumn,
    Index,
} from 'typeorm';

/**
 * 规则触发类型。
 * - behavior: 行为触发（客户完成特定行为时打标签）
 * - schedule: 定时计算（按周期评估条件）
 * - event: 事件触发（如客户添加、客户咨询）
 */
export type TagRuleTrigger = 'behavior' | 'schedule' | 'event';

/**
 * 规则状态。
 * - active: 启用
 * - inactive: 停用
 */
export type TagRuleStatus = 'active' | 'inactive';

/**
 * 标签规则实体 — 自动打标签规则引擎。
 *
 * 设计意图：
 * 1. condition 存储规则条件（JSON：field / op / value）
 *    例如 {"field":"total_messages","op":">","value":10} 表示客户消息总数>10 时打标签
 * 2. triggerType 标识触发方式
 * 3. targetTagIds 为命中规则后要打的标签 ID 列表
 * 4. 定时任务（schedule）按 cron 表达式周期性评估
 *
 * 多租户隔离：tenantId 字段必填，由 TenantSubscriber 自动注入。
 */
@Entity('scrm_tag_rules')
@Index(['tenantId', 'status'])
@Index(['tenantId', 'triggerType'])
export class TagRuleEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'tenant_id', type: 'varchar' })
    tenantId: string;

    /** 规则名称 */
    @Column({ name: 'name', type: 'varchar', length: 128 })
    name: string;

    /** 规则描述 */
    @Column({ name: 'description', type: 'varchar', length: 256, nullable: true })
    description: string | null;

    /** 触发类型 */
    @Column({ name: 'trigger_type', type: 'varchar', length: 16 })
    triggerType: TagRuleTrigger;

    /** 规则条件（JSON 数组，AND 关系） */
    @Column({ name: 'conditions', type: 'text' })
    conditions: string;

    /** 目标标签 ID 列表（JSON 数组） */
    @Column({ name: 'target_tag_ids', type: 'text' })
    targetTagIds: string;

    /** 定时表达式（triggerType=schedule 时有效，cron 格式） */
    @Column({ name: 'cron_expr', type: 'varchar', length: 64, nullable: true })
    cronExpr: string | null;

    /** 规则状态 */
    @Column({ name: 'status', type: 'varchar', length: 16, default: 'active' })
    status: TagRuleStatus;

    /** 上次执行时间 */
    @Column({ name: 'last_executed_at', type: 'timestamp', nullable: true })
    lastExecutedAt: Date | null;

    /** 累计命中次数 */
    @Column({ name: 'hit_count', type: 'int', default: 0 })
    hitCount: number;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at' })
    updatedAt: Date;
}
