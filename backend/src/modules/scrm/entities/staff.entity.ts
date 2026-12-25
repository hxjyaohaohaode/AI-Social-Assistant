import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    UpdateDateColumn,
    Index,
    OneToMany,
} from 'typeorm';
import { ExternalContactEntity } from './external-contact.entity';

/**
 * 员工状态。
 * - active: 在职
 * - resigned: 离职
 * - suspended: 停用
 */
export type StaffStatus = 'active' | 'resigned' | 'suspended';

/**
 * 企微员工实体 — 企业微信中的员工账号。
 *
 * 设计意图：
 * 1. userid 为企微返回的员工 ID，租户内唯一
 * 2. status 控制员工生命周期：active → resigned（触发客户继承流程）
 * 3. onlineStatus 反映员工企微客户端在线状态（online/offline）
 * 4. 客户分配通过 contacts 关联（一对多）
 *
 * 多租户隔离：tenantId 字段必填，由 TenantSubscriber 自动注入。
 */
@Entity('scrm_staffs')
@Index(['tenantId', 'userid'], { unique: true })
export class StaffEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'tenant_id', type: 'varchar' })
    tenantId: string;

    /** 企微员工 ID */
    @Column({ name: 'userid', type: 'varchar', length: 128 })
    userid: string;

    /** 员工姓名 */
    @Column({ name: 'name', type: 'varchar', length: 128 })
    name: string;

    /** 员工头像 URL */
    @Column({ name: 'avatar', type: 'varchar', length: 512, nullable: true })
    avatar: string | null;

    /** 员工所属部门（JSON 数组） */
    @Column({ name: 'department', type: 'text', default: '[]' })
    department: string;

    /** 员工职位 */
    @Column({ name: 'position', type: 'varchar', length: 128, nullable: true })
    position: string | null;

    /** 员工手机号 */
    @Column({ name: 'mobile', type: 'varchar', length: 32, nullable: true })
    mobile: string | null;

    /** 员工状态 */
    @Column({ name: 'status', type: 'varchar', length: 16, default: 'active' })
    status: StaffStatus;

    /** 在线状态（企微客户端） */
    @Column({ name: 'online_status', type: 'varchar', length: 16, default: 'offline' })
    onlineStatus: 'online' | 'offline';

    /** 客户数量上限（企微配置） */
    @Column({ name: 'max_contacts', type: 'int', default: 5000 })
    maxContacts: number;

    /** 当前客户数量 */
    @Column({ name: 'contact_count', type: 'int', default: 0 })
    contactCount: number;

    /** 上次同步时间 */
    @Column({ name: 'last_synced_at', type: 'timestamp', nullable: true })
    lastSyncedAt: Date | null;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at' })
    updatedAt: Date;

    @OneToMany(() => ExternalContactEntity, (contact) => contact.staff)
    contacts: ExternalContactEntity[];
}
