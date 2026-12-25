import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    Index,
} from 'typeorm';

/**
 * RBAC 权限表（新） — 标准 RBAC 权限定义。
 *
 * 设计意图：
 * 1. 与 database/entities/permission.entity.ts 共存，表名加 rbac_ 前缀避免冲突
 * 2. 采用 resource + action 二元组定义权限（如 content + create → content:create）
 *    替代旧表的 module + type 方案，更贴近标准 RBAC 模型
 * 3. code 格式为 "resource:action"（如 content:create, asset:delete），
 *    作为程序内权限校验的统一标识
 * 4. 复合索引 [resource, action] 支持按资源批量加载所有操作权限
 */
@Entity('rbac_permission')
@Index(['code'], { unique: true })
@Index(['resource', 'action'])
export class RbacPermissionEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    /** 权限代码，格式 "resource:action"（如 content:create, asset:delete） */
    @Column({ unique: true, type: 'varchar' })
    code: string;

    @Column({ type: 'varchar' })
    name: string;

    @Column({ type: 'text', nullable: true })
    description: string;

    @Column({ type: 'varchar' })
    resource: string;

    @Column({ type: 'varchar' })
    action: string;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;
}
