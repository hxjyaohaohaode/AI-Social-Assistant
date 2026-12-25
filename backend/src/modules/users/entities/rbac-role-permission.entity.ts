import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    Index,
    Unique,
} from 'typeorm';

/**
 * RBAC 角色-权限关联表（新）。
 *
 * 设计意图：
 * 1. 标准 RBAC 多对多关联表，连接 rbac_role 与 rbac_permission
 * 2. [roleId, permissionId] 唯一约束防止重复授权
 * 3. 双索引支持按角色查权限与按权限查角色的双向查询
 * 4. 不建外键，角色/权限删除时由应用层负责清理关联记录
 */
@Entity('rbac_role_permission')
@Unique('uq_role_permission', ['roleId', 'permissionId'])
@Index(['roleId'])
@Index(['permissionId'])
export class RbacRolePermissionEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'role_id', type: 'varchar' })
    roleId: string;

    @Column({ name: 'permission_id', type: 'varchar' })
    permissionId: string;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;
}
