import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    UpdateDateColumn,
    Index,
} from 'typeorm';

/**
 * 标签维度。
 * - basic: 基础属性标签
 * - behavior: 行为标签
 * - interest: 兴趣标签
 * - value: 价值标签
 * - custom: 自定义标签
 */
export type TagDimension = 'basic' | 'behavior' | 'interest' | 'value' | 'custom';

/**
 * 客户标签实体 — 多维度标签体系。
 *
 * 设计意图：
 * 1. code 为标签编码，租户内唯一
 * 2. dimension 标识标签维度（基础/行为/兴趣/价值/自定义）
 * 3. groupId 关联标签分组（ContactTagGroupEntity 通过 groupId 字段简化）
 * 4. color 用于前端展示
 *
 * 多租户隔离：tenantId 字段必填，由 TenantSubscriber 自动注入。
 */
@Entity('scrm_contact_tags')
@Index(['tenantId', 'code'], { unique: true })
@Index(['tenantId', 'dimension'])
@Index(['tenantId', 'groupId'])
export class ContactTagEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'tenant_id', type: 'varchar' })
    tenantId: string;

    /** 标签名称 */
    @Column({ name: 'name', type: 'varchar', length: 64 })
    name: string;

    /** 标签编码（租户内唯一） */
    @Column({ name: 'code', type: 'varchar', length: 64 })
    code: string;

    /** 标签维度 */
    @Column({ name: 'dimension', type: 'varchar', length: 16, default: 'custom' })
    dimension: TagDimension;

    /** 标签分组 ID */
    @Column({ name: 'group_id', type: 'varchar', nullable: true })
    groupId: string | null;

    /** 标签颜色（前端展示） */
    @Column({ name: 'color', type: 'varchar', length: 16, default: '#4A6FA5' })
    color: string;

    /** 标签描述 */
    @Column({ name: 'description', type: 'varchar', length: 256, nullable: true })
    description: string | null;

    /** 是否系统预设 */
    @Column({ name: 'is_system', type: 'boolean', default: false })
    isSystem: boolean;

    /** 排序 */
    @Column({ name: 'sort_order', type: 'int', default: 0 })
    sortOrder: number;

    /** 关联客户数（缓存值，由定时任务刷新） */
    @Column({ name: 'contact_count', type: 'int', default: 0 })
    contactCount: number;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at' })
    updatedAt: Date;
}
