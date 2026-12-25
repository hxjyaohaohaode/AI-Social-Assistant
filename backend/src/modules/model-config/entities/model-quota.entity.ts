/**
 * 模型配额管理实体
 *
 * 设计意图：
 *   管理每个 Provider/模型/用户的调用配额，支持月度和日度周期。
 *   当配额超限时，根据 stopOnExceed 决定是否停止服务，根据
 *   remindOnExceed + remindThreshold 决定是否提前告警。
 *
 *   - userId 为 null 表示全局配额（对所有用户生效）
 *   - model 为 null 表示该 Provider 下所有模型的合计配额
 *
 * 信息时效：截至 2026-07-15
 */
import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    UpdateDateColumn,
    Index,
} from 'typeorm';

/** 配额周期类型 */
export type QuotaPeriod = 'monthly' | 'daily';

/** 配额计量单位 */
export type QuotaUnit = 'calls' | 'tokens';

@Entity('model_quotas')
export class ModelQuotaEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'provider_key', type: 'varchar' })
    @Index()
    providerKey: string;

    /** 模型 ID，null 表示该 Provider 下所有模型的合计配额 */
    @Column({ name: 'model', type: 'varchar', nullable: true })
    @Index()
    model: string | null;

    /** 用户 ID，null 表示全局配额 */
    @Column({ name: 'user_id', type: 'varchar', nullable: true })
    @Index()
    userId: string | null;

    @Column({
        name: 'period_type',
        default: 'monthly',
        type: 'varchar',
        comment: '配额周期：monthly/daily',
    })
    periodType: QuotaPeriod;

    /** 配额上限 */
    @Column({ name: 'quota_limit', default: 1000, type: 'int' })
    quotaLimit: number;

    /** 已用配额 */
    @Column({ name: 'used_amount', default: 0, type: 'int' })
    usedAmount: number;

    @Column({
        name: 'quota_unit',
        default: 'calls',
        comment: '计量单位：calls/tokens',
    })
    quotaUnit: QuotaUnit;

    @Column({ name: 'period_start', type: 'timestamp' })
    periodStart: Date;

    @Column({ name: 'period_end', type: 'timestamp' })
    periodEnd: Date;

    /** 超额时是否停止服务 */
    @Column({ name: 'stop_on_exceed', default: true, type: 'boolean' })
    stopOnExceed: boolean;

    /** 超额时是否告警 */
    @Column({ name: 'remind_on_exceed', default: true, type: 'boolean' })
    remindOnExceed: boolean;

    /** 告警阈值百分比（如 80 表示用到 80% 时告警） */
    @Column({ name: 'remind_threshold', default: 80, type: 'int' })
    remindThreshold: number;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at' })
    updatedAt: Date;
}
