import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    Index,
} from 'typeorm';

/**
 * 交互历史实体（Task 28 历史回溯审计）
 *
 * 设计意图：
 * - 记录所有助手操作的完整历史（query/create/operate/analyze）
 * - 与 SpriteHistoryEntity 区别：本表侧重操作类型 + durationMs + metadata
 * - 用于审计、回溯、自然语言查询历史
 *
 * 信息时效：截至 2026-07-16
 */
@Entity('sprite_interaction_histories')
@Index(['userId', 'createdAt'])
@Index(['userId', 'actionType'])
@Index(['sessionId'])
export class InteractionHistoryEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'user_id', type: 'varchar' })
    userId: string;

    @Column({ name: 'session_id', type: 'varchar', nullable: true })
    sessionId: string;

    @Column({ name: 'action_type', type: 'varchar' })
    actionType: 'query' | 'create' | 'operate' | 'analyze';

    @Column({ type: 'text' })
    input: string;

    @Column({ type: 'text' })
    output: string;

    @Column({ type: 'simple-json', nullable: true })
    metadata: Record<string, unknown>;

    @Column({ name: 'duration_ms', type: 'integer', default: 0 })
    durationMs: number;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;
}
