﻿﻿﻿﻿﻿import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
} from 'typeorm';
import { UserRoleEntity } from './user-role.entity';

@Entity('users')
export class UserEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /**
   * 多租户隔离字段 — 用户所属租户 ID。
   *
   * 设计意图：
   * 1. V4 SaaS 化扩展：所有用户绑定到租户，通过 tenant_id 实现行级隔离
   * 2. 由 TenantSubscriber 在插入时自动注入（从 TenantContext 读取）
   * 3. 由 TenantQueryFilter 在查询时自动添加 WHERE tenant_id = ? 条件
   * 4. 旧用户（V2/V3 创建）默认归属平台租户 'default'，由 seed 阶段补充
   * 5. nullable=true 仅为兼容 V2/V3 旧数据；新数据强制要求填充
   */
  @Column({ name: 'tenant_id', type: 'varchar', nullable: true })
  tenantId: string;

  @Column({ unique: true, type: 'varchar' })
  username: string;

  @Column({ unique: true, type: 'varchar' })
  email: string;

  @Column({ name: 'password_hash', type: 'varchar' })
  passwordHash: string;

  @Column({ name: 'display_name', type: 'varchar', nullable: true })
  displayName: string;

  @Column({ name: 'avatar_url', type: 'text', nullable: true })
  avatarUrl: string;

  @Column({ nullable: true, type: 'varchar' })
  department: string;

  @Column({ name: 'is_active', default: true, type: 'boolean' })
  isActive: boolean;

  /**
   * 用户-角色关联列表（Junction Entity 模式）。
   *
   * 设计意图：
   * 1. 通过 UserRoleEntity 关联到角色，支持 assignedAt / assignedBy 等元数据
   * 2. eager + cascade：加载用户时自动加载角色关联，保存用户时级联保存关联
   * 3. 访问角色：user.userRoles.map(ur => ur.role)
   * 4. 获取角色名：user.userRoles.map(ur => ur.role.name)
   *
   * 历史变更：原 ManyToMany + JoinTable 已替换为 OneToMany + UserRoleEntity，
   * 以支持角色分配审计（谁在何时分配了角色）。
   */
  @OneToMany(() => UserRoleEntity, (userRole) => userRole.user, {
    eager: true,
    cascade: true,
  })
  userRoles: UserRoleEntity[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
