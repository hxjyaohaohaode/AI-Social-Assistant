import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    Index,
} from 'typeorm';

/**
 * 人格反馈实体（Task 23.3）
 *
 * 设计意图：
 * - 记录用户对每种人格回复的 like / dislike 反馈
 * - 用于人格学习：统计各人格的反馈分布，指导表达方式微调
 * - messageContent 与 responseContent 保留原始对话，便于离线分析
 */
@Entity('sprite_personality_feedbacks')
@Index(['personalityId', 'createdAt'])
@Index(['userId', 'createdAt'])
export class PersonalityFeedbackEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'personality_id', type: 'varchar' })
    personalityId: string;

    @Column({ name: 'user_id', type: 'varchar' })
    userId: string;

    @Column({ name: 'feedback_type', type: 'varchar' })
    feedbackType: 'like' | 'dislike';

    @Column({ name: 'message_content', type: 'text' })
    messageContent: string;

    @Column({ name: 'response_content', type: 'text' })
    responseContent: string;

    @Column({ name: 'comment', type: 'text', nullable: true })
    comment: string;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;
}
