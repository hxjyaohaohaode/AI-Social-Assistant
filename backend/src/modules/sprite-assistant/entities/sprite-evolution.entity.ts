﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    Index,
} from 'typeorm';

/**
 * 智能助手自我进化实体
 *
 * 设计意图：
 * - 每次对话后总结经验（成功模式 / 失败教训），版本号自动递增
 * - effectMetrics 记录进化前后的效果对比（如响应满意度、错误率）
 * - changeType 区分 prompt 更新 / 知识库扩展 / 策略调整
 */
@Entity('sprite_evolutions')
@Index(['version'])
export class SpriteEvolutionEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ type: 'integer', unique: true })
    version: number;

    @Column({ name: 'change_type', type: 'varchar' })
    changeType: 'prompt_update' | 'knowledge_add' | 'strategy_adjust' | 'failure_lesson' | 'success_pattern';

    @Column({ name: 'change_content', type: 'text' })
    changeContent: string;

    @Column({ name: 'change_diff', type: 'simple-json', nullable: true })
    changeDiff: { before: unknown; after: unknown };

    @Column({ name: 'effect_metrics', type: 'simple-json', nullable: true })
    effectMetrics: {
        satisfactionBefore?: number;
        satisfactionAfter?: number;
        errorRateBefore?: number;
        errorRateAfter?: number;
        sampleSize?: number;
    };

    @Column({ name: 'applied_at', nullable: true, type: 'timestamp' })
    appliedAt: Date;

    @Column({ name: 'is_active', default: true, type: 'boolean' })
    isActive: boolean;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;
}
