import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index } from 'typeorm';

/**
 * 权限类型枚举：菜单权限 / 数据权限 / 操作权限。
 * 设计意图：区分三类权限，前端可按类型分组展示，后端可按类型执行不同校验逻辑。
 */
export type PermissionType = 'menu' | 'data' | 'operation';

/**
 * 权限实体 — 权限目录（Permission Catalog）。
 *
 * 设计意图：
 * 1. 作为系统所有可用权限的"注册表"，记录每个权限的代码、名称、所属模块和类型
 * 2. 角色通过 RoleEntity.permissions (JSON) 字段引用权限代码（如 "menu:ai_studio"）
 * 3. 前端权限分配树从此表读取，按 module + type 分组渲染
 * 4. 权限代码使用 "类型:资源" 格式（如 menu:ai_studio, data:own_accounts, operation:create_content）
 *
 * 数据来源：backend/src/database/seeds/permissions.seed.ts
 * 权限代码与前端路由/操作一一对应，变更需同步前后端
 */
@Entity('permissions')
@Index(['module', 'type'])
export class PermissionEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** 权限代码，全局唯一，格式为 "type:resource"（如 menu:ai_studio, operation:publish_content） */
  @Column({ unique: true, type: 'varchar' })
  code: string;

  /** 权限名称（中文展示名） */
  @Column({ type: 'varchar' })
  name: string;

  /** 所属模块（如 ai_studio, matrix, publish, dashboard, settings, assets, collection, topic_planner, customer_service, lead_engine, content） */
  @Column({ type: 'varchar' })
  module: string;

  /** 权限类型：menu（菜单可见性）/ data（数据范围）/ operation（操作许可） */
  @Column({ type: 'varchar' })
  type: PermissionType;

  /** 权限描述（说明该权限控制什么） */
  @Column({ type: 'text', nullable: true })
  description: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
