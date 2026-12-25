import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    UpdateDateColumn,
    Index,
    ManyToOne,
    JoinColumn,
} from 'typeorm';
import { StaffEntity } from './staff.entity';

/**
 * 客户添加来源渠道。
 * - qr_code: 二维码添加
 * - share: 用户分享添加
 * - group: 群聊添加
 * - import: 批量导入
 * - other: 其他
 */
export type ExternalContactSource = 'qr_code' | 'share' | 'group' | 'import' | 'other';

/**
 * 客户状态。
 * - active: 正常跟进中
 * - lost: 已流失（删除好友）
 * - transferred: 已转交
 * - blacklisted: 黑名单
 */
export type ExternalContactStatus = 'active' | 'lost' | 'transferred' | 'blacklisted';

/**
 * 企微外部联系人实体 — 客户在企业微信中的记录。
 *
 * 设计意图：
 * 1. externalUserId 为企微返回的外部联系人 ID，租户内唯一
 * 2. staffId 关联负责员工，支持客户继承（员工离职 → 客户转交）
 * 3. tags 字段存储客户标签（与 ContactTagEntity 多对多简化为 JSON 数组）
 * 4. remark 为员工对客户的备注名，name 为客户微信昵称
 *
 * 多租户隔离：tenantId 字段必填，由 TenantSubscriber 自动注入。
 */
@Entity('scrm_external_contacts')
@Index(['tenantId', 'staffId'])
@Index(['tenantId', 'externalUserId'], { unique: true })
export class ExternalContactEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'tenant_id', type: 'varchar' })
    tenantId: string;

    /** 企微外部联系人 ID */
    @Column({ name: 'external_userid', type: 'varchar', length: 128 })
    externalUserId: string;

    /** 负责员工 ID（关联 StaffEntity） */
    @Column({ name: 'staff_id', type: 'varchar' })
    staffId: string;

    /** 客户微信昵称 */
    @Column({ name: 'name', type: 'varchar', length: 128 })
    name: string;

    /** 员工对客户的备注名 */
    @Column({ name: 'remark', type: 'varchar', length: 128, nullable: true })
    remark: string | null;

    /** 客户头像 URL */
    @Column({ name: 'avatar', type: 'varchar', length: 512, nullable: true })
    avatar: string | null;

    /** 添加来源 */
    @Column({ name: 'source', type: 'varchar', length: 32, default: 'other' })
    source: ExternalContactSource;

    /** 客户状态 */
    @Column({ name: 'status', type: 'varchar', length: 16, default: 'active' })
    status: ExternalContactStatus;

    /** 客户标签 ID 列表（JSON 数组） */
    @Column({ name: 'tag_ids', type: 'text', default: '[]' })
    tagIds: string;

    /**
     * Wave 5 客户闭环（Task 4.2）：关联客户跟进模块客户 ID（cf_customers.id，可空）。
     * 手动导入路径（source='import'）建立的联系人携带闭环客户身份，
     * 使 SCRM 标签体系与线索/客户实体贯通（企微 contact_sync 显式未实现，走已有数据源）。
     */
    @Index()
    @Column({ name: 'customer_id', type: 'varchar', nullable: true })
    customerId: string | null;

    /** Wave 5 客户闭环（Task 4.2）：关联线索 ID（leads.id，可空） */
    @Index()
    @Column({ name: 'lead_id', type: 'varchar', nullable: true })
    leadId: string | null;

    /** 添加时间（企微返回） */
    @Column({ name: 'added_at', type: 'timestamp', nullable: true })
    addedAt: Date | null;

    /** 上次同步时间 */
    @Column({ name: 'last_synced_at', type: 'timestamp', nullable: true })
    lastSyncedAt: Date | null;

    /** 客户扩展信息（JSON：手机号、邮箱、公司等） */
    @Column({ name: 'extra', type: 'text', default: '{}' })
    extra: string;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at' })
    updatedAt: Date;

    @ManyToOne(() => StaffEntity, (staff) => staff.contacts, {
        onDelete: 'CASCADE',
    })
    @JoinColumn({ name: 'staff_id' })
    staff: StaffEntity;
}
