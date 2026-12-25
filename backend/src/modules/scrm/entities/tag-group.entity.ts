import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    UpdateDateColumn,
    Index,
} from 'typeorm';

/**
 * 标签分组实体 — 用于对标签进行分组管理。
 *
 * 设计意图：
 * 1. 一个分组下可有多个标签（通过 ContactTagEntity.groupId 关联）
 * 2. 支持批量操作（按分组打标签、移除标签）
 * 3. 支持导入导出
 *
 * 多租户隔离：tenantId 字段必填，由 TenantSubscriber 自动注入。
 */
@Entity('scrm_tag_groups')
@Index(['tenantId', 'code'], { unique: true })
export class ContactTagGroupEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'tenant_id', type: 'varchar' })
    tenantId: string;

    /** 分组名称 */
    @Column({ name: 'name', type: 'varchar', length: 64 })
    name: string;

    /** 分组编码（租户内唯一） */
    @Column({ name: 'code', type: 'varchar', length: 64 })
    code: string;

    /** 分组描述 */
    @Column({ name: 'description', type: 'varchar', length: 256, nullable: true })
    description: string | null;

    /** 排序 */
    @Column({ name: 'sort_order', type: 'int', default: 0 })
    sortOrder: number;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at' })
    updatedAt: Date;
}
