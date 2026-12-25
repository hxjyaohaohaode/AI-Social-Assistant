import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    Index,
} from 'typeorm';

/** 消息类型 */
export type MessageType = 'text' | 'image' | 'video' | 'audio' | 'file' | 'system';

/** 消息方向：inbound 客户发来 / outbound 我方发出 */
export type MessageDirection = 'inbound' | 'outbound';

/**
 * 客服消息实体
 *
 * 设计意图：
 *   1. 规范化设计：每条消息独立一行，便于分页、检索、统计
 *   2. 区分消息类型（text/image/video/audio/file/system）和方向（inbound/outbound）
 *   3. 标识 AI 回复 vs 人工回复 vs 平台转发
 *   4. 标识是否已被人工接管处理
 *
 * 表名 cs_messages2 用于避免与未来潜在的 cs_messages 表冲突。
 *
 * 信息时效：截至 2026-07-15
 */
@Entity('cs_messages2')
export class MessageEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    /** 关联会话 ID */
    @Index()
    @Column({ name: 'session_id', type: 'varchar' })
    sessionId: string;

    /** 来源平台 */
    @Index()
    @Column({ type: 'varchar', length: 32 })
    platform: string;

    /** 平台侧用户 ID（消息发送方在平台侧的 ID） */
    @Column({ name: 'source_user_id', type: 'varchar', length: 128 })
    sourceUserId: string;

    /** 平台侧用户昵称（冗余存储，便于历史回溯） */
    @Column({ name: 'source_user_name', type: 'varchar', length: 128, nullable: true })
    sourceUserName: string | null;

    /** 消息内容 */
    @Column({ type: 'text' })
    content: string;

    /** 消息类型 */
    @Column({ name: 'message_type', type: 'varchar', length: 16, default: 'text' })
    messageType: MessageType;

    /** 消息方向 */
    @Column({ type: 'varchar', length: 16, default: 'inbound' })
    direction: MessageDirection;

    /** 是否为 AI 自动回复 */
    @Column({ name: 'ai_reply', type: 'boolean', default: false })
    aiReply: boolean;

    /** 是否已被人工处理 */
    @Column({ name: 'agent_handled', type: 'boolean', default: false })
    agentHandled: boolean;

    /** 处理人 ID（仅 agentHandled=true 时有值） */
    @Column({ name: 'handled_by', type: 'varchar', length: 64, nullable: true })
    handledBy: string | null;

    /** 平台侧消息 ID（用于幂等去重） */
    @Index(['externalMessageId'])
    @Column({ name: 'external_message_id', type: 'varchar', length: 128, nullable: true })
    externalMessageId: string | null;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;
}
