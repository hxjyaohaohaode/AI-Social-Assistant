import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { RbacController } from './controllers/rbac.controller';
import { RbacService } from './services/rbac.service';
import { UserEntity } from '../../database/entities/user.entity';
import { RoleEntity } from '../../database/entities/role.entity';
import { UserRoleEntity } from '../../database/entities/user-role.entity';
import { RbacRoleEntity } from './entities/rbac-role.entity';
import { RbacPermissionEntity } from './entities/rbac-permission.entity';
import { RbacRolePermissionEntity } from './entities/rbac-role-permission.entity';
import { RbacUserRoleEntity } from './entities/rbac-user-role.entity';

/**
 * 用户与 RBAC 权限模块
 *
 * 设计意图：
 *   1. 注册用户管理（UsersController/UsersService）与 RBAC 权限体系（RbacController/RbacService）
 *   2. 导出 RbacService，供其他模块使用
 *   3. RBAC 关联表实体在此注册，确保 TypeORM 自动同步 schema
 *   4. 与 auth 模块解耦：本模块专注标准 RBAC，auth 模块专注认证（JWT/登录）
 *
 * 变更记录：B-02 双权限体系合并 — 旧 common/guards/permission.guard.ts 已删除，
 * 权限校验统一由全局 APP_GUARD（modules/auth/guards/permission.guard.ts）承担
 *
 * 信息时效：截至 2026-08-14
 */
@Module({
    imports: [
        TypeOrmModule.forFeature([
            UserEntity,
            RoleEntity,
            UserRoleEntity,
            RbacRoleEntity,
            RbacPermissionEntity,
            RbacRolePermissionEntity,
            RbacUserRoleEntity,
        ]),
    ],
    controllers: [UsersController, RbacController],
    providers: [UsersService, RbacService],
    exports: [UsersService, RbacService],
})
export class UsersModule {}
