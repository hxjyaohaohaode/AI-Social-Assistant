import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    UpdateDateColumn,
    Index,
} from 'typeorm';

/**
 * 转化事件类型
 * - order: 下单
 * - payment: 付款
 * - repurchase: 复购
 * - refund: 退款
 * - churn: 流失
 */
export type ConversionEventType =
    | 'order'
    | 'payment'
    | 'repurchase'
    | 'refund'
    | 'churn';

/**
 * 转化事件来源渠道
 */
export type ConversionSource =
    | 'douyin'
    | 'xiaohongshu'
    | 'wechat_channel'
    | 'offline'
    | 'other';

/**
 * 转化事件实体
 *
 * 设计意图：
 *   1. 记录客户全生命周期的关键转化节点（下单/付款/复购/退款/流失）
 *   2. 通过 customerId 关联客户，通过 leadId 反向追溯线索来源
 *   3. amount + currency 支持多币种金额记录，支撑 LTV 计算
 *   4. occurredAt 区别于 createdAt，记录真实业务发生时间（允许回补历史事件）
 *
 * 信息时效：截至 2026-07-18
 */
@Entity('ct_conversion_events')
@Index(['customerId', 'eventType'])
@Index(['leadId'])
@Index(['occurredAt'])
export class ConversionEventEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    /** 关联客户 ID（必填，对应 cf_customers.id） */
    @Index()
    @Column({ name: 'customer_id', type: 'varchar' })
    customerId: string;

    /** 关联线索 ID（可空，用于反向追溯线索来源） */
    @Column({ name: 'lead_id', type: 'varchar', nullable: true })
    leadId: string | null;

    /** 关联跟进任务 ID（可空，转化由跟进任务触发时填写） */
    @Column({ name: 'task_id', type: 'varchar', nullable: true })
    taskId: string | null;

    /**
     * Wave 5 客户闭环（Task 4.2）：内容来源归因（关联发布内容/作品 ID，可空）。
     * DTO 未显式携带时从线索的 contentId 透传（采集→线索→转化全链归因）。
     */
    @Index()
    @Column({ name: 'content_id', type: 'varchar', nullable: true })
    contentId: string | null;

    /** 事件类型 */
    @Column({ name: 'event_type', type: 'varchar', length: 32 })
    eventType: ConversionEventType;

    /** 来源渠道 */
    @Column({ name: 'source', type: 'varchar', length: 32, default: 'other' })
    source: ConversionSource;

    /** 转化金额（元，支持小数） */
    @Column({ name: 'amount', type: 'decimal', precision: 12, scale: 2, default: 0 })
    amount: number;

    /** 币种（ISO 4217，默认 CNY） */
    @Column({ name: 'currency', type: 'varchar', length: 8, default: 'CNY' })
    currency: string;

    /** 商品/订单标识（可空，便于关联外部订单系统） */
    @Column({ name: 'product_sku', type: 'varchar', length: 128, nullable: true })
    productSku: string | null;

    /** 订单号（可空） */
    @Column({ name: 'order_no', type: 'varchar', length: 64, nullable: true })
    orderNo: string | null;

    /** 事件备注 */
    @Column({ type: 'text', nullable: true })
    note: string | null;

    /** 事件发生时间（业务真实时间，允许回补） */
    @Column({ name: 'occurred_at', type: 'timestamp' })
    occurredAt: Date;

    /** 操作人 ID（可空，系统自动记录为 null） */
    @Column({ name: 'operator_id', type: 'varchar', length: 64, nullable: true })
    operatorId: string | null;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at' })
    updatedAt: Date;
}
