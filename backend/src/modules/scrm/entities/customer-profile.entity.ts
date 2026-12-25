import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    UpdateDateColumn,
    Index,
} from 'typeorm';

/**
 * 客户档案实体 — 客户 360° 画像。
 *
 * 设计意图：
 * 1. externalContactId 关联 ExternalContactEntity（一对一）
 * 2. profile 存储客户完整画像（JSON：基础属性 + 行为统计 + 兴趣偏好 + 价值评分 + 自定义字段）
 *    例如 {
 *      basic: { age: 28, gender: 'male', city: '上海' },
 *      behavior: { total_messages: 50, last_active: '2026-07-15', visit_count: 12 },
 *      interest: ['美妆', '时尚', '旅行'],
 *      value: { rfm_score: 'A1B2', ltv: 1200, tier: 'gold' },
 *      custom: { birthday: '1998-05-20', notes: 'VIP客户' }
 *    }
 * 3. score 为综合评分（0-100），由多维度加权计算
 *
 * 多租户隔离：tenantId 字段必填，由 TenantSubscriber 自动注入。
 */
@Entity('scrm_customer_profiles')
@Index(['tenantId', 'externalContactId'], { unique: true })
export class CustomerProfileEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'tenant_id', type: 'varchar' })
    tenantId: string;

    /** 关联外部联系人 ID */
    @Column({ name: 'external_contact_id', type: 'varchar' })
    externalContactId: string;

    /** 综合评分（0-100） */
    @Column({ name: 'score', type: 'int', default: 0 })
    score: number;

    /** RFM 评分等级 */
    @Column({ name: 'rfm_score', type: 'varchar', length: 8, nullable: true })
    rfmScore: string | null;

    /** 客户分层（高价值/普通/沉睡/流失风险） */
    @Column({ name: 'tier', type: 'varchar', length: 32, nullable: true })
    tier: string | null;

    /** 客户全维度画像（JSON） */
    @Column({ name: 'profile', type: 'text', default: '{}' })
    profile: string;

    /** 上次画像更新时间 */
    @Column({ name: 'last_updated_at', type: 'timestamp', nullable: true })
    lastUpdatedAt: Date | null;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at' })
    updatedAt: Date;
}
