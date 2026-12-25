import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    UpdateDateColumn,
    DeleteDateColumn,
    Index,
} from 'typeorm';

/**
 * RBAC 角色表（新） — 标准 RBAC 角色定义。
 *
 * 设计意图：
 * 1. 与 database/entities/role.entity.ts 共存，表名加 rbac_ 前缀避免冲突
 * 2. 标准 RBAC 模型：角色作为权限的集合，通过 rbac_role_permission 关联权限
 * 3. code 全局唯一，用于程序内引用（如 super_admin/operator/creator）
 * 4. 现有 role_entity 采用 permissions JSON 数组方式，本表采用关联表方式，
 *    便于权限的细粒度管理与变更审计
 * 5. deletedAt 支持软删除：删除角色时仅标记，不物理移除，便于审计回溯
 */
@Entity('rbac_role')
@Index(['code'], { unique: true })
export class RbacRoleEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ type: 'varchar' })
    name: string;

    @Column({ unique: true, type: 'varchar' })
    code: string;

    @Column({ type: 'text', nullable: true })
    description: string;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at' })
    updatedAt: Date;

    /** 软删除时间戳：null 表示未删除，非 null 表示已软删除 */
    @DeleteDateColumn({ name: 'deleted_at', nullable: true })
    deletedAt: Date | null;
}
