import {
  Controller,
  Get,
  Post,
  Body,
  Query,
  DefaultValuePipe,
  ParseIntPipe,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiResponse } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { MetricsService, MetricsOverview } from './metrics.service';
import { ReportRoutePerformanceDto } from './dto/report-route-performance.dto';
import { ReportWebVitalsDto } from './dto/report-web-vitals.dto';

/**
 * 前端性能指标接收端（Task 2.3 / M-04）。
 *
 * 权限设计（B-02 合并后的单一权限体系）：
 *   - 上报端点：data:own_accounts —— 全部预定义角色共同拥有的"基线已认证权限"
 *     （见 database/seeds/roles.seed.ts:96/119/137/153），即登录即可上报；
 *     认证依赖 access_token cookie（sendBeacon 无法携带 Authorization 头，
 *     jwt.strategy 的 extractJwtFromCookie 恰好覆盖该场景）
 *   - 查询端点：analytics:view —— 与 /dashboard 看板同口径（analyst 及以上，
 *     对应前端路由 access: 'canAnalyze'）
 *
 * 限流：显式收紧到 60 次/分钟（合法批量上报为 5 秒/次 ≈ 12 次/分钟，余量充足），
 * 防止异常客户端刷库。@Throttle 按 'mutate' throttler 名覆盖（CustomThrottlerGuard 约定）。
 *
 * 信息时效：截至 2026-08-14
 */
@ApiTags('前端性能指标')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('data:own_accounts')
@Controller('metrics')
export class MetricsController {
  constructor(private readonly metricsService: MetricsService) {}

  @Post('route-performance')
  @Throttle({ mutate: { limit: 60, ttl: 60_000 } })
  @ApiOperation({ summary: '接收前端路由加载/API 耗时批量上报（route_load / api_timing）' })
  @ApiResponse({ status: 201, description: '入库条数' })
  async reportRoutePerformance(
    @Body() dto: ReportRoutePerformanceDto,
    @CurrentUser() user: { id: string },
  ): Promise<{ accepted: number }> {
    return this.metricsService.recordRoutePerformance(dto, user.id);
  }

  @Post('web-vitals')
  @Throttle({ mutate: { limit: 60, ttl: 60_000 } })
  @ApiOperation({ summary: '接收前端 Web Vitals 批量上报（LCP/FID/CLS/FCP/TTFB/INP）' })
  @ApiResponse({ status: 201, description: '入库条数' })
  async reportWebVitals(
    @Body() dto: ReportWebVitalsDto,
    @CurrentUser() user: { id: string },
  ): Promise<{ accepted: number }> {
    return this.metricsService.recordWebVitals(dto, user.id);
  }

  @Get('overview')
  @RequirePermissions('analytics:view')
  @ApiOperation({ summary: '性能指标聚合概览：窗口内 P95、慢路由 Top N、Web Vitals 分布' })
  @ApiResponse({ status: 200, description: '聚合结果' })
  async getOverview(
    @Query('hours', new DefaultValuePipe(24), ParseIntPipe) hours: number,
    @Query('slowLimit', new DefaultValuePipe(10), ParseIntPipe) slowLimit: number,
  ): Promise<MetricsOverview> {
    // 查询参数范围钳制：hours 1-168、slowLimit 1-50（非法值就近收敛而非报错；
    // SQL 参数全程占位符绑定，无拼接注入面）
    const safeHours = Math.min(168, Math.max(1, Number.isFinite(hours) ? hours : 24));
    const safeLimit = Math.min(50, Math.max(1, Number.isFinite(slowLimit) ? slowLimit : 10));
    return this.metricsService.getOverview(safeHours, safeLimit);
  }
}
