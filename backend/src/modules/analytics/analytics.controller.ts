import { Controller, Get, Post, Patch, Body, Query, Param, UseGuards, Sse, Res } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { Observable } from 'rxjs';
import type { Response } from 'express';
import { AnalyticsService } from './analytics.service';
import { DashboardMetricsService } from './dashboard-metrics.service';
import { AnalyticsAdvancedService, AnalyticsFilter } from './analytics-advanced.service';
import { AnalyticsSyncService } from './analytics-sync.service';
import { RealtimeMonitorService } from './realtime-monitor.service';
import { AlertService } from './alert.service';
import { ReportGeneratorService } from './report-generator.service';
import { CreateAlertRuleDto, UpdateAlertRuleDto, TriggerSyncDto } from './analytics.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
// 性能优化：缓存装饰器，用于热点数据接口
import { Cacheable, CacheEvict } from '../../common/decorators/cache.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';

/**
 * 数据分析与效果追踪控制器
 * 路由前缀：/api/dashboard
 * 支撑 12 步闭环中「效果追踪」环节
 */
@ApiTags('数据分析')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('analytics:view')
@Controller('dashboard')
export class AnalyticsController {
  constructor(
    private readonly analyticsService: AnalyticsService,
    private readonly dashboardMetricsService: DashboardMetricsService,
    private readonly advancedService: AnalyticsAdvancedService,
    private readonly syncService: AnalyticsSyncService,
    private readonly monitorService: RealtimeMonitorService,
    private readonly alertService: AlertService,
    private readonly reportGeneratorService: ReportGeneratorService,
  ) { }

  // ============ 基础分析接口 ============

  @Get('overview')
  @ApiOperation({ summary: '获取数据概览' })
  // 性能优化：仪表盘概览为热点数据，缓存 1 分钟（60000ms），减少重复聚合查询
  @Cacheable('dashboard:overview', 60_000)
  async getOverview() {
    return this.analyticsService.getOverview();
  }

  @Get('metrics')
  @ApiOperation({ summary: '获取四维看板指标（content|platform|customer|ai）' })
  async getDashboardMetrics(@Query('dimension') dimension = 'content') {
    return this.dashboardMetricsService.getMetrics(dimension);
  }
  @Get('trends')
  @ApiOperation({ summary: '获取趋势数据' })
  // 性能优化：趋势数据按 days 维度缓存 1 分钟，{query:days} 占位符从 query 提取 days 参数
  @Cacheable('dashboard:trends:{query:days}', 60_000)
  async getTrends(@Query('days') days = 7) {
    return this.analyticsService.getTrends(Number(days));
  }

  @Get('ranking')
  @ApiOperation({ summary: '获取排行榜数据' })
  async getRanking(
    @Query('type') type = 'content',
    @Query('limit') limit = 10,
    @Query('platform') platform?: string,
  ) {
    return this.analyticsService.getRanking(type, Number(limit), platform);
  }

  @Get('anomalies')
  @ApiOperation({ summary: '获取异常数据' })
  async getAnomalies(
    @Query('days') days = 7,
    @Query('threshold') threshold = 2,
  ) {
    return this.analyticsService.getAnomalies(Number(days), Number(threshold));
  }

  @Get('platform-distribution')
  @ApiOperation({ summary: '获取平台分布数据' })
  // 性能优化：平台分布为低频变更的聚合数据，缓存 5 分钟（300000ms）
  @Cacheable('dashboard:platform-distribution', 300_000)
  async getPlatformDistribution() {
    return this.analyticsService.getPlatformDistribution();
  }

  @Get('account-health')
  @ApiOperation({ summary: '获取账号健康度统计' })
  // 性能优化：账号健康度为聚合统计，缓存 5 分钟（300000ms）
  @Cacheable('dashboard:account-health', 300_000)
  async getAccountHealth() {
    return this.analyticsService.getAccountHealth();
  }

  // ============ Task 7.3: 数据追踪记录接口 ============

  @Get('tracking-records')
  @ApiOperation({ summary: '获取数据追踪记录列表（数据中心首页）' })
  @ApiQuery({ name: 'platform', required: false })
  @ApiQuery({ name: 'contentId', required: false })
  @ApiQuery({ name: 'startDate', required: false })
  @ApiQuery({ name: 'endDate', required: false })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'pageSize', required: false })
  async listTrackingRecords(
    @Query('platform') platform?: string,
    @Query('contentId') contentId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('page') page = 1,
    @Query('pageSize') pageSize = 20,
  ) {
    return this.analyticsService.listTrackingRecords({
      platform,
      contentId,
      startDate,
      endDate,
      page: Number(page),
      pageSize: Number(pageSize),
    });
  }

  @Get('tracking-overview')
  @ApiOperation({ summary: '获取数据追踪汇总指标（总播放/互动/粉丝）' })
  // 性能优化：数据追踪汇总为聚合查询，缓存 1 分钟（60000ms）
  @Cacheable('dashboard:tracking-overview', 60_000)
  async getTrackingOverview() {
    return this.analyticsService.getTrackingOverview();
  }

  // ============ 报表导出接口 ============

  @Get('reports/:type/pdf')
  @ApiOperation({ summary: '导出报表 PDF（周报 weekly / 月报 monthly）' })
  async exportReportPdf(
    @Param('type') type: string,
    @Res() res: Response,
  ) {
    if (type !== 'weekly' && type !== 'monthly') {
      res.status(400).json({ code: 400, message: '报表类型仅支持 weekly/monthly', data: null });
      return;
    }
    try {
      const buffer = await this.reportGeneratorService.exportPdf(type);
      res.set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${type}-report.pdf"`,
        'Content-Length': buffer.length.toString(),
      });
      res.send(buffer);
    } catch (e) {
      res.status(500).json({ code: 500, message: (e as Error).message, data: null });
    }
  }

  // ============ AI 智能洞察接口 ============

  @Get('ai-insights')
  @ApiOperation({ summary: '获取 AI 智能洞察（基于 LLM 真实分析）' })
  async getAiInsights() {
    return this.reportGeneratorService.generateAiInsights();
  }

  // ============ 多平台数据同步接口 ============

  @Post('sync')
  @ApiOperation({ summary: '触发多平台数据同步（触发式拉取）' })
  // 性能优化：数据同步后清除所有 dashboard 缓存，确保下次查询拿到最新数据
  @CacheEvict('dashboard:*')
  async triggerSync(@Body() dto: TriggerSyncDto) {
    if (dto.platform) {
      return this.syncService.syncPlatform(
        dto.platform,
        dto.triggerType || 'triggered',
      );
    }
    return this.syncService.syncAllPlatforms(dto.triggerType || 'triggered');
  }

  @Post('sync/:platform')
  @ApiOperation({ summary: '同步指定平台数据' })
  async syncPlatform(
    @Param('platform') platform: string,
    @Query('triggerType') triggerType?: string,
  ) {
    return this.syncService.syncPlatform(
      platform,
      (triggerType as 'scheduled' | 'triggered' | 'event') || 'triggered',
    );
  }

  @Get('sync-logs')
  @ApiOperation({ summary: '查询数据同步日志' })
  async listSyncLogs(
    @Query('page') page = 1,
    @Query('pageSize') pageSize = 20,
  ) {
    return this.syncService.listSyncLogs(Number(page), Number(pageSize));
  }

  // ============ 实时监控接口 ============

  @Sse('realtime')
  @ApiOperation({ summary: 'SSE 实时监控数据流（每30秒推送）' })
  getRealtimeStream(): Observable<MessageEvent> {
    return this.monitorService.getRealtimeStream();
  }

  @Get('realtime/snapshot')
  @ApiOperation({ summary: '获取最新指标快照' })
  async getLatestSnapshot() {
    const snapshot = this.monitorService.getLatestSnapshot();
    if (!snapshot) {
      return this.monitorService.collectSnapshot();
    }
    return snapshot;
  }

  @Get('realtime/history')
  @ApiOperation({ summary: '获取历史指标快照列表' })
  async getSnapshotHistory() {
    return this.monitorService.getSnapshotHistory();
  }

  // ============ 效果预警接口 ============

  @Post('alerts/rules')
  @ApiOperation({ summary: '创建预警规则' })
  async createAlertRule(
    @CurrentUser() user: { id: string },
    @Body() dto: CreateAlertRuleDto,
  ) {
    return this.alertService.createRule({
      name: dto.name,
      metric: dto.metric,
      operator: dto.operator,
      threshold: dto.threshold,
      windowHours: dto.windowHours ?? 24,
      platform: dto.platform ?? '',
      isEnabled: true,
      severity: dto.severity ?? 'warning',
      cooldownMinutes: dto.cooldownMinutes ?? 60,
      createdBy: user.id,
    });
  }

  @Get('alerts/rules')
  @ApiOperation({ summary: '查询预警规则列表' })
  @ApiQuery({ name: 'isEnabled', required: false })
  async listAlertRules(@Query('isEnabled') isEnabled?: string) {
    const enabled = isEnabled === undefined ? undefined : isEnabled === 'true';
    return this.alertService.listRules(enabled);
  }

  @Patch('alerts/rules/:id')
  @ApiOperation({ summary: '更新预警规则' })
  async updateAlertRule(
    @Param('id') id: string,
    @Body() dto: UpdateAlertRuleDto,
  ) {
    return this.alertService.updateRule(id, dto);
  }

  @Post('alerts/check')
  @ApiOperation({ summary: '手动触发预警规则评估' })
  async runAlertCheck() {
    await this.alertService.runAlertCheck();
    return { message: '预警评估已触发' };
  }

  @Get('alerts/events')
  @ApiOperation({ summary: '查询预警事件列表' })
  async listAlertEvents(
    @Query('page') page = 1,
    @Query('pageSize') pageSize = 20,
  ) {
    return this.alertService.listEvents(Number(page), Number(pageSize));
  }

  @Post('alerts/events/:id/resolve')
  @ApiOperation({ summary: '标记预警事件已处理' })
  async resolveAlertEvent(@Param('id') id: string) {
    return this.alertService.resolveEvent(id);
  }

  // ============ Task 17.1: 多维度高级分析接口 ============

  /**
   * Task 17.1: 转化率分析
   * 支持按时间/平台/账号/内容维度筛选（Task 17.2）
   */
  @Get('conversion')
  @ApiOperation({ summary: '转化率分析（Task 17.1）' })
  @ApiQuery({ name: 'platform', required: false })
  @ApiQuery({ name: 'accountId', required: false })
  @ApiQuery({ name: 'contentId', required: false })
  @ApiQuery({ name: 'startDate', required: false })
  @ApiQuery({ name: 'endDate', required: false })
  async getConversion(
    @Query('platform') platform?: string,
    @Query('accountId') accountId?: string,
    @Query('contentId') contentId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    const filters: AnalyticsFilter = { platform, accountId, contentId, startDate, endDate };
    return this.advancedService.getConversion(filters);
  }

  /**
   * Task 17.1: ROI 分析
   * 返回投入产出比，优先使用归因服务的真实成本数据
   */
  @Get('roi')
  @ApiOperation({ summary: 'ROI 投入产出分析（Task 17.1）' })
  @ApiQuery({ name: 'platform', required: false })
  @ApiQuery({ name: 'accountId', required: false })
  @ApiQuery({ name: 'contentId', required: false })
  @ApiQuery({ name: 'startDate', required: false })
  @ApiQuery({ name: 'endDate', required: false })
  async getRoi(
    @Query('platform') platform?: string,
    @Query('accountId') accountId?: string,
    @Query('contentId') contentId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    const filters: AnalyticsFilter = { platform, accountId, contentId, startDate, endDate };
    return this.advancedService.getRoi(filters);
  }

  /**
   * Task 17.1: 竞品对比
   * 同平台内不同账号的指标对比，返回 Top N 账号
   */
  @Get('competitor')
  @ApiOperation({ summary: '竞品对比分析（Task 17.1）' })
  @ApiQuery({ name: 'platform', required: false })
  @ApiQuery({ name: 'accountId', required: false })
  @ApiQuery({ name: 'contentId', required: false })
  @ApiQuery({ name: 'startDate', required: false })
  @ApiQuery({ name: 'endDate', required: false })
  @ApiQuery({ name: 'topN', required: false })
  async getCompetitor(
    @Query('platform') platform?: string,
    @Query('accountId') accountId?: string,
    @Query('contentId') contentId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('topN') topN = 10,
  ) {
    const filters: AnalyticsFilter = { platform, accountId, contentId, startDate, endDate };
    return this.advancedService.getCompetitor(filters, Number(topN));
  }

  /**
   * Task 17.1: 趋势预测
   * 基于历史 N 天数据，使用线性回归预测未来 7 天趋势
   */
  @Get('trend-prediction')
  @ApiOperation({ summary: '趋势预测分析（Task 17.1）' })
  @ApiQuery({ name: 'historicalDays', required: false })
  @ApiQuery({ name: 'predictDays', required: false })
  async getTrendPrediction(
    @Query('historicalDays') historicalDays = 30,
    @Query('predictDays') predictDays = 7,
  ) {
    return this.advancedService.getTrendPrediction(Number(historicalDays), Number(predictDays));
  }

  /**
   * Task 17.1: 归因分析汇总
   * 整合 AttributionService 的数据，返回归因分析摘要
   */
  @Get('attribution-summary')
  @ApiOperation({ summary: '归因分析汇总（Task 17.1）' })
  async getAttributionSummary() {
    return this.advancedService.getAttributionSummary();
  }
}
