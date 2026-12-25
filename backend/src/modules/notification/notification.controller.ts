import { Controller, Get, Post, Param, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { NotificationService } from './notification.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';

@ApiTags('通知')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('data:own_accounts')
@Controller('notifications')
export class NotificationController {
  constructor(private readonly notificationService: NotificationService) { }

  @Get('unread-count')
  @ApiOperation({ summary: '获取未读通知数量' })
  async getUnreadCount(@CurrentUser() user: { id: string }) {
    const count = await this.notificationService.getUnreadCount(user.id);
    return { count };
  }

  @Get()
  @ApiOperation({ summary: '获取通知列表' })
  async findAll(
    @CurrentUser() user: { id: string },
    @Query('page') page = 1,
    @Query('pageSize') pageSize = 20,
    @Query('isRead') isRead?: string,
  ) {
    const unreadOnly = isRead === undefined ? undefined : isRead === 'false';
    return this.notificationService.findByUser(user.id, Number(page), Number(pageSize), unreadOnly === true);
  }

  @Post(':id/read')
  @ApiOperation({ summary: '标记通知已读' })
  async markRead(@Param('id') id: string, @CurrentUser() user: { id: string }) {
    return this.notificationService.markRead(id, user.id);
  }

  @Post('read-all')
  @ApiOperation({ summary: '全部标记已读' })
  async markAllRead(@CurrentUser() user: { id: string }) {
    return this.notificationService.markAllRead(user.id);
  }
}
