import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    Index,
    Unique,
} from 'typeorm';

/**
 * RBAC 用户-角色关联表（新）。
 *
 * 设计意图：
 * 1. 标准 RBAC 多对多关联表，连接 user 与 rbac_role
 * 2. [userId, roleId] 唯一约束防止重复分配角色
 * 3. 与 database/entities/user-role.entity.ts 共存：
 *    - 旧表 user_role_assignments 含 assignedBy 审计字段
 *    - 本表为标准 RBAC 精简版，供新权限系统使用
 * 4. 双索引支持按用户查角色与按角色查用户的双向查询
 */
@Entity('rbac_user_role')
@Unique('uq_user_role_rbac', ['userId', 'roleId'])
@Index(['userId'])
@Index(['roleId'])
export class RbacUserRoleEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'user_id', type: 'varchar' })
    userId: string;

    @Column({ name: 'role_id', type: 'varchar' })
    roleId: string;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;
}
