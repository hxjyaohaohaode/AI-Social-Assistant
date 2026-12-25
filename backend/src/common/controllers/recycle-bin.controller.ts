/**
 * 回收站控制器 — 对外 RESTful 接口
 *
 * 设计意图：
 *   1. 路由前缀 /api/recycle-bin（全局前缀 /api + 本控制器 recycle-bin）
 *   2. 提供列表查询、恢复、彻底删除、清空过期四个接口
 *   3. 清空过期接口仅管理员可调用（通过 @Roles 装饰器限制）
 *   4. 所有写操作通过 @CurrentUser 获取操作者 ID，用于权限校验与审计
 *
 * 信息时效：截至 2026-07-19
 */
import {
  Controller,
  Get,
  Post,
  Delete,
  Param,
  Query,
  Logger,
  BadRequestException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { RecycleBinService } from '../services/recycle-bin.service';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RequirePermissions } from '../../modules/auth/decorators/permissions.decorator';

@ApiTags('回收站')
@ApiBearerAuth()
// 2026-08-22 修复：类级 @Roles('admin','operator') 会把"被删内容的所有者本人"
// 挡在门外（普通用户无法查看/恢复自己的回收站记录）。回收站本质是个人空间，
// 服务层已强制 record.userId 归属（super_admin 旁路），此处仅需一个
// 所有登录角色用户均持有的基础权限作为 fail-closed 元数据。
// clearExpired 单独保留 @Roles('super_admin','admin')。
@RequirePermissions('data:own_accounts')
@Controller('recycle-bin')
export class RecycleBinController {
  private readonly logger = new Logger(RecycleBinController.name);

  constructor(private readonly recycleService: RecycleBinService) {}

  @Get()
  @ApiOperation({ summary: '查询回收站列表（分页+按类型筛选）' })
  @ApiQuery({ name: 'entityType', required: false, type: String })
  @ApiQuery({ name: 'status', required: false, type: String })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'pageSize', required: false, type: Number })
  async list(
    @Query('entityType') entityType?: string,
    @Query('status') status?: 'in_recycle_bin' | 'restored' | 'permanently_deleted',
    @Query('page') page?: number,
    @Query('pageSize') pageSize?: number,
    @CurrentUser() user?: { id: string; roleCodes?: string[] },
  ) {
    // 2026-08-22 越权修复：service 层强制非 super_admin 仅见本人记录
    return this.recycleService.list(
      {
        userId: user?.id,
        entityType,
        status,
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      },
      user ? { id: user.id, roleCodes: user.roleCodes } : undefined,
    );
  }

  @Post(':id/restore')
  @ApiOperation({ summary: '从回收站恢复（返回 originalData 供业务层回写）' })
  async restore(
    @Param('id') id: string,
    @CurrentUser() user: { id: string; roleCodes?: string[] },
  ) {
    if (!id) {
      throw new BadRequestException('recycleId 参数必填');
    }
    return this.recycleService.restore(id, { id: user.id, roleCodes: user.roleCodes });
  }

  @Delete(':id')
  @ApiOperation({ summary: '彻底删除回收站记录（标记为 permanently_deleted）' })
  async permanentDelete(
    @Param('id') id: string,
    @CurrentUser() user: { id: string; roleCodes?: string[] },
  ) {
    if (!id) {
      throw new BadRequestException('recycleId 参数必填');
    }
    return this.recycleService.permanentDelete(id, { id: user.id, roleCodes: user.roleCodes });
  }

  @Delete('expired/clear')
  @ApiOperation({ summary: '清空所有已过期项（仅管理员）' })
  @Roles('super_admin', 'admin')
  async clearExpired() {
    return this.recycleService.clearExpired();
  }
}
