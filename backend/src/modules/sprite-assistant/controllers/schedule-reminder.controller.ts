import {
    Controller,
    Get,
    Post,
    Put,
    Delete,
    Param,
    Body,
    Query,
    NotFoundException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { ScheduleService } from '../services/schedule.service';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../auth/decorators/permissions.decorator';

/**
 * 日程提醒控制器（Task 27）
 *
 * 端点：
 * - POST /sprite-assistant/schedule/parse           解析自然语言日程
 * - POST /sprite-assistant/schedule/reminders       创建提醒
 * - GET  /sprite-assistant/schedule/reminders       列表
 * - PUT  /sprite-assistant/schedule/reminders/:id   更新
 * - DELETE /sprite-assistant/schedule/reminders/:id 删除
 * - GET  /sprite-assistant/schedule/notifications   到期通知（前端轮询）
 * - POST /sprite-assistant/schedule/optimize        AI 优化日程排序
 * - POST /sprite-assistant/schedule/notifications/:id/complete  标记通知已读
 */
@ApiTags('日程提醒')
@ApiBearerAuth()
@RequirePermissions('data:own_accounts')
@Controller('sprite-assistant/schedule')
export class ScheduleReminderController {
    constructor(private readonly scheduleService: ScheduleService) { }

    @Post('parse')
    @ApiOperation({ summary: '自然语言解析为日程结构' })
    async parse(@Body() body: { text: string }) {
        return this.scheduleService.parseNaturalLanguageSchedule(body.text);
    }

    @Post('reminders')
    @ApiOperation({ summary: '创建提醒' })
    async create(
        @Body() body: {
            title: string;
            description?: string;
            dueAt: string;
            notifyBefore?: number;
            priority?: 'high' | 'medium' | 'low';
            relatedTaskId?: string;
            estimatedMinutes?: number;
        },
        @CurrentUser() user: { id: string },
    ) {
        return this.scheduleService.createReminder({
            userId: user.id,
            ...body,
        });
    }

    @Get('reminders')
    @ApiOperation({ summary: '获取用户提醒列表' })
    async list(
        @CurrentUser() user: { id: string },
        @Query('status') status?: string,
        @Query('priority') priority?: string,
    ) {
        return this.scheduleService.listReminders(user.id, { status, priority });
    }

    @Put('reminders/:id')
    @ApiOperation({ summary: '更新提醒' })
    async update(
        @Param('id') id: string,
        @Body() body: Partial<{
            title: string;
            description: string;
            dueAt: string;
            notifyBefore: number;
            priority: 'high' | 'medium' | 'low';
            status: 'pending' | 'fired' | 'completed' | 'cancelled';
            estimatedMinutes: number;
        }>,
    ) {
        const updated = await this.scheduleService.updateReminder(id, body);
        if (!updated) throw new NotFoundException(`提醒 ${id} 不存在`);
        return updated;
    }

    @Delete('reminders/:id')
    @ApiOperation({ summary: '删除提醒' })
    async delete(@Param('id') id: string) {
        const ok = await this.scheduleService.deleteReminder(id);
        if (!ok) throw new NotFoundException(`提醒 ${id} 不存在`);
        return { ok: true };
    }

    @Get('notifications')
    @ApiOperation({ summary: '获取到期通知（前端轮询）' })
    async notifications(@CurrentUser() user: { id: string }) {
        return this.scheduleService.getNotifications(user.id);
    }

    @Post('notifications/:id/complete')
    @ApiOperation({ summary: '标记通知为已完成' })
    async complete(@Param('id') id: string) {
        await this.scheduleService.markCompleted(id);
        return { ok: true };
    }

    @Post('optimize')
    @ApiOperation({ summary: 'AI 优化日程排序' })
    async optimize(@CurrentUser() user: { id: string }) {
        return this.scheduleService.optimizeSchedule(user.id);
    }
}
