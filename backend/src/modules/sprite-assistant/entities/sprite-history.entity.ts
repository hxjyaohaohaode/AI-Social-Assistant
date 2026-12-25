﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    Index,
} from 'typeorm';

/**
 * 智能助手交互历史实体（Hermes 长期记忆 Agent）
 *
 * 设计意图：
 * - 记录所有用户交互（消息 / 操作 / 反馈），支持跨会话回溯
 * - intent 字段保存 NLU 解析后的意图标签，便于"上周三我问了你什么"这类查询
 * - sessionId 用于关联同一会话的多条消息
 */
@Entity('sprite_histories')
@Index(['userId', 'createdAt'])
@Index(['userId', 'sessionId'])
export class SpriteHistoryEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'user_id', type: 'varchar' })
    userId: string;

    @Column({ name: 'session_id', type: 'varchar', nullable: true })
    @Index()
    sessionId: string;

    @Column({ type: 'text' })
    message: string;

    @Column({ type: 'simple-json', nullable: true })
    attachments: Record<string, unknown>;

    @Column({ default: 'user' })
    role: 'user' | 'assistant' | 'system';

    @Column({ nullable: true, type: 'varchar' })
    intent: string;

    @Column({ type: 'simple-json', nullable: true })
    entities: Record<string, unknown>;

    @Column({ nullable: true, type: 'varchar' })
    feedback: 'like' | 'dislike' | null;

    @Column({ name: 'feedback_comment', type: 'text', nullable: true })
    feedbackComment: string;

    @Column({ name: 'tokens_used', type: 'integer', default: 0 })
    tokensUsed: number;

    @Column({ name: 'response_time_ms', type: 'integer', nullable: true })
    responseTimeMs: number;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;
}
