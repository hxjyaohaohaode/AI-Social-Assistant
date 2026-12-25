import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    Index,
} from 'typeorm';

/**
 * 反馈记录实体（Task 29 反馈学习）
 *
 * 设计意图：
 * - 记录用户对助手消息的点赞 / 点踩
 * - 存储原始 messageContent / responseContent / context 用于离线分析
 * - learned 字段标记是否已被 learnFromFeedback 消费
 * - preferenceRules 由 service 内常量维护（注入 systemPrompt）
 *
 * 信息时效：截至 2026-07-16
 */
@Entity('sprite_feedback_records')
@Index(['userId', 'createdAt'])
@Index(['userId', 'feedbackType'])
@Index(['messageId'])
export class FeedbackRecordEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'user_id', type: 'varchar' })
    userId: string;

    @Column({ name: 'message_id', type: 'varchar' })
    messageId: string;

    @Column({ name: 'feedback_type', type: 'varchar' })
    feedbackType: 'like' | 'dislike';

    @Column({ name: 'message_content', type: 'text' })
    messageContent: string;

    @Column({ name: 'response_content', type: 'text' })
    responseContent: string;

    @Column({ type: 'simple-json', nullable: true })
    context: Record<string, unknown>;

    @Column({ type: 'text', nullable: true })
    comment: string;

    @Column({ type: 'boolean', default: false })
    learned: boolean;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;
}
