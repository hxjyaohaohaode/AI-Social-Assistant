import { Controller, Post, Get, Body, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { FeedbackLoopService } from './feedback-loop.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';

/**
 * 限流说明（2026-08-23 P2）：CustomThrottlerGuard 仅注册 'get'/'mutate'
 * 两个命名 throttler，'default' 键不会命中任何桶，故用 'get' 键覆盖。
 */

@ApiTags('数据回收闭环')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('data:own_accounts')
@Controller('feedback-loop')
export class FeedbackLoopController {
  constructor(private readonly feedbackLoopService: FeedbackLoopService) { }

  @Post('collect')
  @ApiOperation({ summary: '手动触发全平台数据回收' })
  async manualCollect(
    @Body() body?: { platforms?: string[]; dateRange?: { start: string; end: string } },
  ) {
    return this.feedbackLoopService.collectAllPlatforms(body?.platforms, body?.dateRange);
  }

  // 2026-08-23 P2：GET /report 实际会触发全平台数据回收（重操作），限流 2 次/分钟
  @Throttle({ get: { limit: 2, ttl: 60000 } })
  @Get('report')
  @ApiOperation({ summary: '获取最新回收报告' })
  async getReport(@Query('date') date?: string) {
    return this.feedbackLoopService.collectAllPlatforms(undefined, date ? { start: date, end: date } : undefined);
  }

  @Post('daily-report')
  @ApiOperation({ summary: '手动生成日报' })
  async manualDailyReport(@Body() body?: { date?: string }) {
    return this.feedbackLoopService.dailyReport(body?.date);
  }
}
