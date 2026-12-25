﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  OneToMany,
  Index,
} from 'typeorm';
import { UserRoleEntity } from './user-role.entity';

/**
 * 权限代码列表类型 — 存储在 RoleEntity.permissions JSON 字段中。
 * 示例：['menu:ai_studio', 'menu:dashboard', 'operation:create_content', 'data:own_accounts']
 */
export type PermissionCodeList = string[];

/**
 * 角色实体 — RBAC 中的"角色"层。
 *
 * 设计意图：
 * 1. 角色是权限的集合，用户通过角色间接获得权限
 * 2. permissions 字段存储权限代码数组（如 ["menu:ai_studio", "operation:create_content"]）
 * 3. code 字段为角色唯一编码（如 super_admin, admin, operator），用于程序内引用
 * 4. 预定义角色：super_admin / admin / operator / creator / viewer
 *
 * 关系：RoleEntity.userRoles (OneToMany) -> UserRoleEntity (ManyToOne) -> UserEntity
 */
@Entity('roles')
export class RoleEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** 角色名称（展示用，可重复，可变） */
  @Column({ type: 'varchar', length: 128 })
  name: string;

  /**
   * 角色编码 — P0-05 强制唯一非空，作为 JWT role_codes 与全链路权限比对的不可变标识。
   *
   * 设计意图：
   * 1. length: 64 足够容纳 '<domain>:<sub-domain>:<role>' 格式（如 'content:reviewer:lead'）
   * 2. unique: true + @Index({ unique: true }) 双重保障数据库层唯一性
   * 3. nullable: false 拒绝无 code 的角色记录（防御性约束）
   *
   * 来源：JWT 角色字段统一 spec（harden-all-audit-findings P0-05）
   */
  @Index({ unique: true })
  @Column({ type: 'varchar', length: 64, unique: true, nullable: false })
  code: string;

  @Column({ type: 'text', nullable: true })
  description: string;

  /**
   * 权限代码列表，JSON 格式存储。
   * 每个元素为 PermissionEntity.code（如 "menu:ai_studio", "operation:publish_content"）。
   * super_admin 角色的 permissions 包含 "*" 表示全部权限。
   */
  @Column({ type: 'simple-json', default: '[]' })
  permissions: PermissionCodeList;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  /** 用户-角色关联列表（反向关系，通过 UserRoleEntity 关联到用户） */
  @OneToMany(() => UserRoleEntity, (userRole) => userRole.role)
  userRoles: UserRoleEntity[];
}
