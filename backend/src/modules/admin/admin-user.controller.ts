import { Controller, Post, Body, HttpCode, HttpStatus } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { AdminUserService } from './admin-user.service';
import { CreateUserDto } from './dto/create-user.dto';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';

/**
 * 内部用户创建端点 — P0-04 替代公开注册的受控入口。
 *
 * 安全策略：
 * 1. 类级 @RequirePermissions('sys:user:create') — 由全局 PermissionGuard 校验
 * 2. 仅 super_admin（* 通配）与 admin（显式授权）可调用
 * 3. 与 users.controller（@Roles 装饰）的职责划分：
 *    - users.controller 管理用户 CRUD 与角色分配（super_admin 专属）
 *    - admin-user.controller 专注内部创建用户入口（admin 即可，更宽松）
 *
 * 来源：spec.md P0-04 "Requirement: 内部用户创建端点"
 */
@ApiTags('用户管理-内部')
@ApiBearerAuth()
@RequirePermissions('sys:user:create')
@Controller('admin/users')
export class AdminUserController {
    constructor(private readonly adminUserService: AdminUserService) {}

    @Post()
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({ summary: '内部创建用户（受 sys:user:create 权限保护）' })
    async createUser(@Body() dto: CreateUserDto) {
        return this.adminUserService.createUser(dto);
    }
}
