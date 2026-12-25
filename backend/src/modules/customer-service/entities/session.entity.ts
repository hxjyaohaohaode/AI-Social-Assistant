import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    UpdateDateColumn,
    Index,
} from 'typeorm';

/**
 * 会话状态
 * - active: AI 自动回复中
 * - waiting: 等待人工接管
 * - agent: 人工接管中
 * - closed: 已关闭
 */
export type SessionStatus = 'active' | 'waiting' | 'agent' | 'closed';

/**
 * 客服会话实体
 *
 * 设计意图：
 *   与 ai-customer-service 模块的 ConversationEntity 区分：
 *   - 本实体使用规范化设计（消息独立存表，不存 simple-json 数组）
 *   - 支持 AI/人工接管切换的显式状态机
 *   - 关联 CustomerEntity（可空，未识别客户为 null）
 *
 * 表名 cs_sessions2 用于避免与 ai-customer-service 模块的 cs_conversations 表冲突。
 *
 * 信息时效：截至 2026-07-15
 */
@Entity('cs_sessions2')
export class SessionEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    /** 来源平台：douyin / xiaohongshu / wechat_channel 等 */
    @Index()
    @Column({ type: 'varchar', length: 32 })
    platform: string;

    /** 平台侧用户唯一 ID */
    @Index()
    @Column({ name: 'source_user_id', type: 'varchar', length: 128 })
    sourceUserId: string;

    /** 平台侧用户昵称 */
    @Column({ name: 'source_user_name', type: 'varchar', length: 128, nullable: true })
    sourceUserName: string | null;

    /** 关联客户 ID（可空，未识别或未注册为客户时为 null） */
    @Index()
    @Column({ name: 'customer_id', type: 'varchar', nullable: true })
    customerId: string | null;

    /**
     * Wave 5 客户闭环（Task 4.2）：关联线索 ID（可空）。
     * 新会话首条入站消息时按 platform + sourceUserId 反查线索池回填，
     * 使客服会话与线索/客户形成可追溯 ID 链（receiveMessage → resolveLoopIdentity）。
     */
    @Index()
    @Column({ name: 'lead_id', type: 'varchar', nullable: true })
    leadId: string | null;

    /** 会话状态 */
    @Index()
    @Column({ default: 'active', type: 'varchar', length: 16 })
    status: SessionStatus;

    /** 接管客服 ID（仅 status=agent 时有值） */
    @Column({ name: 'assigned_agent', type: 'varchar', length: 64, nullable: true })
    assignedAgent: string | null;

    /** 未读消息数（入站方向，等待处理） */
    @Column({ name: 'unread_count', type: 'integer', default: 0 })
    unreadCount: number;

    /** 最后一条消息时间 */
    @Index()
    @Column({ name: 'last_message_at', type: 'timestamp', nullable: true })
    lastMessageAt: Date | null;

    /** 最后一条消息预览（用于会话列表展示） */
    @Column({ name: 'last_message_preview', type: 'varchar', length: 255, nullable: true })
    lastMessagePreview: string | null;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at' })
    updatedAt: Date;
}
