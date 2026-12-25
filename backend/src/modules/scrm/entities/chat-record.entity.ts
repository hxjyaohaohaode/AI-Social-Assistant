import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    UpdateDateColumn,
    Index,
} from 'typeorm';

/**
 * 消息方向。
 * - incoming: 客户发给员工
 * - outgoing: 员工发给客户
 */
export type ChatMessageDirection = 'incoming' | 'outgoing';

/**
 * 消息类型。
 * - text: 文本
 * - image: 图片
 * - voice: 语音
 * - video: 视频
 * - link: 链接
 * - file: 文件
 * - mini_program: 小程序
 */
export type ChatMessageType =
    | 'text'
    | 'image'
    | 'voice'
    | 'video'
    | 'link'
    | 'file'
    | 'mini_program';

/**
 * 消息审计状态。
 * - normal: 正常
 * - keyword_alert: 关键词命中告警
 * - sensitive_alert: 敏感词命中告警
 * - reviewed: 人工已审核
 */
export type ChatRecordStatus = 'normal' | 'keyword_alert' | 'sensitive_alert' | 'reviewed';

/**
 * 企微沟通记录实体 — 聊天记录同步 + 风险监控。
 *
 * 设计意图：
 * 1. msgId 为企微返回的消息 ID，租户内唯一
 * 2. staffId + externalUserId 标识会话双方
 * 3. status 标识风险监控结果（关键词命中、敏感词命中）
 * 4. content 存储消息内容（文本/JSON 元数据）
 *
 * 多租户隔离：tenantId 字段必填，由 TenantSubscriber 自动注入。
 */
@Entity('scrm_chat_records')
@Index(['tenantId', 'staffId'])
@Index(['tenantId', 'externalUserId'])
@Index(['tenantId', 'msgId'], { unique: true })
@Index(['tenantId', 'status'])
export class ChatRecordEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'tenant_id', type: 'varchar' })
    tenantId: string;

    /** 企微消息 ID */
    @Column({ name: 'msg_id', type: 'varchar', length: 128 })
    msgId: string;

    /** 员工 ID */
    @Column({ name: 'staff_id', type: 'varchar' })
    staffId: string;

    /** 外部联系人 ID（企微） */
    @Column({ name: 'external_userid', type: 'varchar', length: 128 })
    externalUserId: string;

    /** 消息方向 */
    @Column({ name: 'direction', type: 'varchar', length: 16 })
    direction: ChatMessageDirection;

    /** 消息类型 */
    @Column({ name: 'msg_type', type: 'varchar', length: 32 })
    msgType: ChatMessageType;

    /** 消息内容（文本内容或 JSON 元数据） */
    @Column({ name: 'content', type: 'text' })
    content: string;

    /** 消息发送时间（企微返回） */
    @Column({ name: 'msg_time', type: 'timestamp' })
    msgTime: Date;

    /** 命中的关键词列表（JSON 数组） */
    @Column({ name: 'hit_keywords', type: 'text', default: '[]' })
    hitKeywords: string;

    /** 审计状态 */
    @Column({ name: 'status', type: 'varchar', length: 16, default: 'normal' })
    status: ChatRecordStatus;

    /** 审核备注 */
    @Column({ name: 'review_remark', type: 'text', nullable: true })
    reviewRemark: string | null;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at' })
    updatedAt: Date;
}
