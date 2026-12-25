import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Param,
  Body,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { UsersService } from './users.service';
import { UpdateUserDto } from './dto/update-user.dto';
import { AssignRolesDto } from './dto/assign-roles.dto';
import { CreateUserDto } from './dto/create-user.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';

@ApiTags('用户管理')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('super_admin', 'admin', 'operator')
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) { }

  @Post()
  @Roles('super_admin')
  @ApiOperation({ summary: '创建用户' })
  async create(@Body() dto: CreateUserDto) {
    return this.usersService.create(dto);
  }

  // 2026-08-23 P2 越权收紧：全员列表含邮箱等敏感信息，operator 不再可枚举
  // （此前 GET /users 对 operator 放开，可枚举全员邮箱）
  @Get()
  @Roles('super_admin', 'admin')
  @ApiOperation({ summary: '获取用户列表（仅 super_admin/admin）' })
  async findAll(@Query('page') page = 1, @Query('limit') limit = 20) {
    return this.usersService.findAll(Number(page), Number(limit));
  }

  @Get(':id')
  @Roles('super_admin', 'admin')
  @ApiOperation({ summary: '获取用户详情' })
  async findById(@Param('id') id: string) {
    return this.usersService.findById(id);
  }

  @Put(':id')
  @Roles('super_admin', 'admin')
  @ApiOperation({ summary: '更新用户信息' })
  async update(@Param('id') id: string, @Body() dto: UpdateUserDto) {
    return this.usersService.update(id, dto);
  }

  @Delete(':id')
  @Roles('super_admin')
  @ApiOperation({ summary: '删除用户' })
  async remove(@Param('id') id: string, @Request() req: { user?: { id?: string } }) {
    // P1：传入操作者身份，服务层禁止自删
    return this.usersService.remove(id, req.user?.id);
  }

  @Put(':id/roles')
  @Roles('super_admin')
  @ApiOperation({ summary: '分配用户角色' })
  async assignRoles(@Param('id') id: string, @Body() dto: AssignRolesDto) {
    return this.usersService.assignRoles(id, dto.roleIds);
  }
}
