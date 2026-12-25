import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
  Unique,
} from 'typeorm';
import { UserEntity } from './user.entity';
import { RoleEntity } from './role.entity';

/**
 * 用户-角色关联实体（Junction Entity with metadata）。
 *
 * 设计意图：
 * 1. 替代简单的 ManyToMany JoinTable，增加 assignedAt（分配时间）和 assignedBy（分配人）字段
 * 2. 记录谁在何时为用户分配了角色，满足审计与合规需求
 * 3. 通过 user.userRoles -> userRole.role 的两级关联加载用户的所有角色
 * 4. 表名 user_role_assignments 避免与旧 user_roles JoinTable 冲突（开发期 synchronize 自动建表）
 *
 * 关系链：UserEntity.userRoles (OneToMany) -> UserRoleEntity.role (ManyToOne, eager) -> RoleEntity
 */
@Entity('user_role_assignments')
@Unique('uq_user_role', ['userId', 'roleId'])
@Index(['userId'])
@Index(['roleId'])
export class UserRoleEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** 关联用户 ID */
  @Column({ name: 'user_id', type: 'varchar' })
  userId: string;

  /** 关联角色 ID */
  @Column({ name: 'role_id', type: 'varchar' })
  roleId: string;

  /** 分配时间 */
  @CreateDateColumn({ name: 'assigned_at' })
  assignedAt: Date;

  /** 分配人用户 ID（system 表示系统初始化） */
  @Column({ name: 'assigned_by', type: 'varchar', default: 'system' })
  assignedBy: string;

  /** 关联用户实体 */
  @ManyToOne(() => UserEntity, (user) => user.userRoles, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  /** 关联角色实体（eager: true 确保加载用户时自动加载角色） */
  @ManyToOne(() => RoleEntity, (role) => role.userRoles, {
    eager: true,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'role_id' })
  role: RoleEntity;
}
