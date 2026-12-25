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
import { RoleService } from './role.service';
import {
  CreateRoleDto,
  UpdateRoleDto,
  UpdateRolePermissionsDto,
  AssignRoleUsersDto,
} from './dto/role.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

/**
 * 角色管理控制器 — 提供 RBAC 角色 CRUD、权限分配、用户分配接口。
 *
 * 路由前缀：/auth/roles
 * 权限要求：super_admin 或 admin 角色可访问（仅 super_admin 可创建/删除/修改）
 *
 * 来源：Task 30 多用户权限体系规格
 */
@ApiTags('角色权限管理')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('super_admin', 'admin')
@Controller('auth/roles')
export class RoleController {
  constructor(private readonly roleService: RoleService) {}

  @Get()
  @ApiOperation({ summary: '获取角色列表' })
  async findAllRoles() {
    return this.roleService.findAllRoles();
  }

  @Get(':id')
  @ApiOperation({ summary: '获取角色详情' })
  async findRoleById(@Param('id') id: string) {
    return this.roleService.findRoleById(id);
  }

  @Post()
  @Roles('super_admin')
  @ApiOperation({ summary: '创建角色' })
  async createRole(@Body() dto: CreateRoleDto) {
    return this.roleService.createRole(dto);
  }

  @Put(':id')
  @Roles('super_admin')
  @ApiOperation({ summary: '更新角色' })
  async updateRole(@Param('id') id: string, @Body() dto: UpdateRoleDto) {
    return this.roleService.updateRole(id, dto);
  }

  @Delete(':id')
  @Roles('super_admin')
  @ApiOperation({ summary: '删除角色' })
  async deleteRole(@Param('id') id: string) {
    await this.roleService.deleteRole(id);
    return { message: '角色已删除' };
  }

  @Get(':id/permissions')
  @ApiOperation({ summary: '获取角色权限列表' })
  async getRolePermissions(@Param('id') id: string) {
    return { permissions: await this.roleService.getRolePermissions(id) };
  }

  @Put(':id/permissions')
  @Roles('super_admin')
  @ApiOperation({ summary: '更新角色权限' })
  async updateRolePermissions(
    @Param('id') id: string,
    @Body() dto: UpdateRolePermissionsDto,
  ) {
    return { permissions: await this.roleService.updateRolePermissions(id, dto) };
  }

  @Get(':id/users')
  @ApiOperation({ summary: '获取角色下用户列表' })
  async getRoleUsers(@Param('id') id: string) {
    return { items: await this.roleService.getRoleUsers(id) };
  }

  @Put(':id/users')
  @Roles('super_admin')
  @ApiOperation({ summary: '分配用户到角色' })
  async assignRoleUsers(
    @Param('id') id: string,
    @Body() dto: AssignRoleUsersDto,
    @CurrentUser() user: { id: string },
  ) {
    await this.roleService.assignRoleUsers(id, dto, user.id);
    return { message: '用户分配已更新' };
  }
}
