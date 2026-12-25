import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminUserController } from './admin-user.controller';
import { AdminUserService } from './admin-user.service';
import { UserEntity } from '../../database/entities/user.entity';
import { RoleEntity } from '../../database/entities/role.entity';

/**
 * 内部用户管理模块 — P0-04 新增，提供受权限保护的内部用户创建端点。
 *
 * 设计意图：
 * 1. 替代公开注册端点 POST /auth/register（已删除）
 * 2. 与 users 模块解耦：users 模块专注用户 CRUD（@Roles 装饰），
 *    本模块专注内部创建入口（@RequirePermissions 装饰），允许 admin 角色调用
 * 3. 注册 UserEntity 与 RoleEntity 仓储，供 AdminUserService 查询与持久化
 *
 * 来源：spec.md P0-04 "Requirement: 内部用户创建端点"
 */
@Module({
    imports: [TypeOrmModule.forFeature([UserEntity, RoleEntity])],
    controllers: [AdminUserController],
    providers: [AdminUserService],
    exports: [AdminUserService],
})
export class AdminUserModule {}
