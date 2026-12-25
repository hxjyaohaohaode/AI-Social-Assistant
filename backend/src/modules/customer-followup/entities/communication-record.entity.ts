import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    Index,
} from 'typeorm';

/** 沟通渠道 */
export type CommunicationChannel =
    | 'private_message'
    | 'phone'
    | 'email'
    | 'wechat'
    | 'other';

/** 沟通方向：inbound 客户发起 / outbound 我方发起 */
export type CommunicationDirection = 'inbound' | 'outbound';

/**
 * 沟通记录实体
 *
 * 设计意图：
 *   记录与客户之间的每次沟通（电话/私信/邮件/微信），
 *   区分方向（inbound/outbound）与是否为 AI 生成。
 *   为转化追踪提供原始时间线数据。
 *
 * 信息时效：截至 2026-07-15
 */
@Entity('cf_communication_records')
export class CommunicationRecordEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    /** 关联客户 ID */
    @Index()
    @Column({ name: 'customer_id', type: 'varchar' })
    customerId: string;

    /** 关联跟进任务 ID（可空，非任务触发的沟通为 null） */
    @Index()
    @Column({ name: 'task_id', type: 'varchar', nullable: true })
    taskId: string | null;

    /** 沟通渠道 */
    @Column({ type: 'varchar', length: 32, default: 'private_message' })
    channel: CommunicationChannel;

    /** 沟通内容 */
    @Column({ type: 'text' })
    content: string;

    /** 沟通方向 */
    @Column({ type: 'varchar', length: 16, default: 'outbound' })
    direction: CommunicationDirection;

    /** 是否由 AI 生成的话术 */
    @Column({ name: 'ai_generated', type: 'boolean', default: false })
    aiGenerated: boolean;

    /** 操作人 ID（可空，AI 自动发起时为 null） */
    @Column({ name: 'operator_id', type: 'varchar', length: 64, nullable: true })
    operatorId: string | null;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;
}
