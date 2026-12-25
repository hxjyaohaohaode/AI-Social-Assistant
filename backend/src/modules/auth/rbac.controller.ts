import {
  Controller,
  Get,
  Put,
  Param,
  Body,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { RoleService } from './role.service';
import { AssignUserRolesDto } from './dto/role.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

/**
 * RBAC 用户与权限控制器 — 提供用户列表、角色分配、权限目录查询接口。
 *
 * 路由前缀：/auth
 * 端点：
 *   GET  /auth/users          用户列表（分页）
 *   PUT  /auth/users/:id/roles 分配角色给用户
 *   GET  /auth/permissions     所有权限目录
 *
 * 来源：Task 30 多用户权限体系规格
 */
@ApiTags('角色权限管理')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('super_admin', 'admin')
@Controller('auth')
export class RbacController {
  constructor(private readonly roleService: RoleService) {}

  @Get('users')
  @ApiOperation({ summary: '获取用户列表' })
  async findAllUsers(
    @Query('page') page = 1,
    @Query('limit') limit = 20,
  ) {
    return this.roleService.findAllUsers(Number(page), Number(limit));
  }

  @Put('users/:id/roles')
  @Roles('super_admin')
  @ApiOperation({ summary: '分配角色给用户' })
  async assignUserRoles(
    @Param('id') id: string,
    @Body() dto: AssignUserRolesDto,
    @CurrentUser() user: { id: string },
  ) {
    return this.roleService.assignUserRoles(id, dto, user.id);
  }

  @Get('permissions')
  @ApiOperation({ summary: '获取所有权限列表' })
  async findAllPermissions() {
    return { items: await this.roleService.findAllPermissions() };
  }
}
