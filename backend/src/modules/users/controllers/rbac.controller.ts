import {
    Controller,
    Get,
    Post,
    Put,
    Delete,
    Param,
    Body,
    UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { RbacService } from '../services/rbac.service';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { RequirePermissions } from '../../auth/decorators/permissions.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import {
    CreateRbacRoleDto,
    UpdateRbacRoleDto,
    AssignUserRolesDto,
    AssignRolePermissionsDto,
} from '../dto/rbac.dto';

/**
 * RBAC 角色权限管理控制器 — 标准基于角色的访问控制管理端点。
 *
 * 路由前缀：/api/rbac（全局前缀 api + 本控制器 rbac）
 *
 * 端点清单：
 *   POST   /api/rbac/roles                       创建角色（需 settings.role_manage）
 *   PUT    /api/rbac/roles/:id                   更新角色（需 settings.role_manage）
 *   DELETE /api/rbac/roles/:id                   删除角色（需 settings.role_manage）
 *   GET    /api/rbac/roles                       角色列表（需 settings.role_manage）
 *   GET    /api/rbac/roles/:id                   角色详情含权限（需 settings.role_manage）
 *   POST   /api/rbac/roles/:id/permissions       分配权限给角色（需 settings.role_manage）
 *   GET    /api/rbac/permissions                 权限目录列表（需 settings.role_manage）
 *   POST   /api/rbac/users/:userId/roles         分配角色给用户（需 settings.user_manage）
 *   DELETE /api/rbac/users/:userId/roles/:roleId 撤销用户角色（需 settings.user_manage）
 *   GET    /api/rbac/users/:userId/permissions   查询用户权限（需 settings.user_manage）
 *
 * 设计意图：
 *   1. 所有端点强制 JWT 认证（全局 JwtAuthGuard + 显式声明）
 *   2. 通过 @RequirePermissions 装饰器声明所需权限，由 PermissionGuard 校验
 *   3. 管理类操作（创建/删除/分配）需 settings.role_manage 或 settings.user_manage
 *
 * 信息时效：截至 2026-07-19
 */
@ApiTags('RBAC角色权限管理')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('settings.role_manage')
@Controller('rbac')
export class RbacController {
    constructor(private readonly rbacService: RbacService) { }

    // ───── 角色管理 ─────

    @Post('roles')
    @RequirePermissions('settings.role_manage')
    @ApiOperation({ summary: '创建角色' })
    async createRole(@Body() dto: CreateRbacRoleDto) {
        return this.rbacService.createRole(dto.name, dto.code, dto.description);
    }

    @Put('roles/:id')
    @RequirePermissions('settings.role_manage')
    @ApiOperation({ summary: '更新角色' })
    async updateRole(@Param('id') id: string, @Body() dto: UpdateRbacRoleDto) {
        return this.rbacService.updateRole(id, dto);
    }

    @Delete('roles/:id')
    @RequirePermissions('settings.role_manage')
    @ApiOperation({ summary: '删除角色（软删除）' })
    async deleteRole(@Param('id') id: string) {
        await this.rbacService.deleteRole(id);
        return { ok: true };
    }

    @Get('roles')
    @RequirePermissions('settings.role_manage')
    @ApiOperation({ summary: '角色列表' })
    async listRoles() {
        const items = await this.rbacService.listRoles();
        return { items };
    }

    @Get('roles/:id')
    @RequirePermissions('settings.role_manage')
    @ApiOperation({ summary: '角色详情（含权限列表）' })
    async getRoleDetail(@Param('id') id: string) {
        return this.rbacService.getRoleDetail(id);
    }

    // ───── 权限管理 ─────

    @Get('permissions')
    @RequirePermissions('settings.role_manage')
    @ApiOperation({ summary: '所有权限列表' })
    async listPermissions() {
        const items = await this.rbacService.listPermissions();
        return { items };
    }

    @Post('roles/:id/permissions')
    @RequirePermissions('settings.role_manage')
    @ApiOperation({ summary: '分配权限给角色（批量替换）' })
    async assignPermissionsToRole(
        @Param('id') id: string,
        @Body() dto: AssignRolePermissionsDto,
    ) {
        const permissions = await this.rbacService.replaceRolePermissions(id, dto.permissionCodes);
        return { permissions };
    }

    // ───── 用户-角色关联 ─────

    @Post('users/:userId/roles')
    @RequirePermissions('settings.user_manage')
    @ApiOperation({ summary: '分配角色给用户（批量）' })
    async assignUserRoles(
        @Param('userId') userId: string,
        @Body() dto: AssignUserRolesDto,
        @CurrentUser() operator: { id: string },
    ) {
        // 逐个分配（幂等），失败任一即抛错
        for (const roleId of dto.roleIds) {
            await this.rbacService.assignRoleToUser(userId, roleId);
        }
        const roles = await this.rbacService.getUserRoles(userId);
        return {
            userId,
            roles,
            assignedBy: operator.id,
        };
    }

    @Delete('users/:userId/roles/:roleId')
    @RequirePermissions('settings.user_manage')
    @ApiOperation({ summary: '撤销用户角色' })
    async revokeUserRole(
        @Param('userId') userId: string,
        @Param('roleId') roleId: string,
    ) {
        await this.rbacService.revokeRoleFromUser(userId, roleId);
        return { ok: true };
    }

    @Get('users/:userId/permissions')
    @RequirePermissions('settings.user_manage')
    @ApiOperation({ summary: '查询用户所有权限' })
    async getUserPermissions(@Param('userId') userId: string) {
        const [permissions, roles] = await Promise.all([
            this.rbacService.getUserPermissions(userId),
            this.rbacService.getUserRoles(userId),
        ]);
        return { userId, permissions, roles };
    }
}
