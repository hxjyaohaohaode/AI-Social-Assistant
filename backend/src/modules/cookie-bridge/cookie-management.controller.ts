import {
  Controller,
  Get,
  Delete,
  Post,
  Param,
  Query,
  HttpCode,
  HttpStatus,
  Logger,
  BadRequestException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { CookieManagementService } from './services/cookie-management.service';
import { TaskDispatcherService } from './services/task-dispatcher.service';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';

/**
 * Cookie 桥接层管理控制器 — 只读查询 + 状态变更操作。
 *
 * 路由设计：
 *   - /cookie-bridge/cookies          Cookie 记录 CRUD（GET/DELETE）
 *   - /cookie-bridge/events           事件日志查询（GET）
 *   - /cookie-bridge/calibrations     校准记录查询（GET）
 *   - /cookie-bridge/publish-records  发布记录查询（GET，追踪降级）
 *   - /cookie-bridge/metrics          指标汇总（GET，仪表盘用）
 *
 * 与 CookieBridgeController 的边界：
 *   - CookieBridgeController：写入侧（dispatch 任务、接收 webhook）
 *   - CookieManagementController：读取侧 + 状态变更（list/get/delete/logout/metrics）
 *
 * 信息时效: 截至 2026-07-27
 */
@ApiTags('Cookie 桥接层 - 管理')
@ApiBearerAuth()
@RequirePermissions('system:admin')
@Controller('cookie-bridge')
export class CookieManagementController {
  private readonly logger = new Logger(CookieManagementController.name);

  constructor(
    private readonly managementService: CookieManagementService,
    private readonly taskDispatcher: TaskDispatcherService,
  ) {}

  // -------------------- Cookie 记录管理 --------------------

  @Get('cookies')
  @ApiOperation({ summary: 'Cookie 记录列表', description: '分页查询 Cookie 记录，支持平台/状态/关键词过滤' })
  @ApiQuery({ name: 'page', required: false, type: Number, description: '页码（默认 1）' })
  @ApiQuery({ name: 'pageSize', required: false, type: Number, description: '每页数量（默认 20，最大 100）' })
  @ApiQuery({ name: 'platform', required: false, type: String, description: '平台筛选' })
  @ApiQuery({ name: 'status', required: false, type: String, description: '状态筛选：valid/invalid/unknown/expired' })
  @ApiQuery({ name: 'keyword', required: false, type: String, description: '账号名关键词模糊匹配' })
  async listCookies(
    @Query('page') page?: number,
    @Query('pageSize') pageSize?: number,
    @Query('platform') platform?: 'douyin' | 'xiaohongshu' | 'wechat_channel',
    @Query('status') status?: 'valid' | 'invalid' | 'unknown' | 'expired',
    @Query('keyword') keyword?: string,
    @Query('orderBy') orderBy?: 'lastCheckAt' | 'createdAt' | 'expiresAt',
  ) {
    return this.managementService.listCookies({
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
      platform,
      status,
      keyword,
      orderBy,
    });
  }

  @Get('cookies/:id')
  @ApiOperation({ summary: 'Cookie 记录详情' })
  async getCookie(@Param('id') id: string) {
    return this.managementService.getCookie(id);
  }

  @Delete('cookies/:id')
  @ApiOperation({ summary: '删除 Cookie 记录', description: '删除失效或多余的 Cookie 记录，保留事件日志用于审计' })
  async deleteCookie(@Param('id') id: string) {
    return this.managementService.deleteCookie(id);
  }

  @Post('cookies/:id/logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '注销 Cookie', description: '将 Cookie 标记为失效，不删除记录，用于主动登出场景' })
  async logoutCookie(@Param('id') id: string) {
    return this.managementService.logoutCookie(id);
  }

  @Post('cookies/:id/refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '刷新 Cookie 状态', description: '强制重新检测 Cookie 有效性（绕过 5 分钟缓存）' })
  async refreshCookie(@Param('id') id: string) {
    const cookie = await this.managementService.getCookie(id);
    return this.taskDispatcher.checkCookie({
      platform: cookie.platform,
      account: cookie.accountName,
      forceRefresh: true,
    });
  }

  // -------------------- Cookie 扫码登录 --------------------

  @Post('cookies/login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '启动 Cookie 扫码登录', description: '生成二维码，用户扫码后完成 Cookie 登录' })
  async startLogin(@Query('platform') platform: 'douyin' | 'xiaohongshu' | 'wechat_channel', @Query('account') account: string) {
    if (!platform || !account) {
      throw new BadRequestException('platform 和 account 必填');
    }
    return this.taskDispatcher.startCookieLogin({ platform, account });
  }

  @Get('cookies/login/status')
  @ApiOperation({ summary: '查询 Cookie 登录状态' })
  async checkLogin(
    @Query('platform') platform: 'douyin' | 'xiaohongshu' | 'wechat_channel',
    @Query('account') account: string,
  ) {
    if (!platform || !account) {
      throw new BadRequestException('platform 和 account 必填');
    }
    return this.taskDispatcher.checkCookieLogin({ platform, account });
  }

  // -------------------- 事件日志查询 --------------------

  @Get('events')
  @ApiOperation({ summary: '事件日志列表', description: '分页查询事件日志，支持类型/严重级别/平台/时间范围过滤' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'pageSize', required: false, type: Number })
  @ApiQuery({ name: 'eventType', required: false, type: String })
  @ApiQuery({ name: 'severity', required: false, type: String, description: 'info/warning/error/critical' })
  @ApiQuery({ name: 'platform', required: false, type: String })
  @ApiQuery({ name: 'accountName', required: false, type: String })
  @ApiQuery({ name: 'taskId', required: false, type: String })
  @ApiQuery({ name: 'startTime', required: false, type: String, description: 'ISO 8601 时间' })
  @ApiQuery({ name: 'endTime', required: false, type: String, description: 'ISO 8601 时间' })
  async listEvents(
    @Query('page') page?: number,
    @Query('pageSize') pageSize?: number,
    @Query('eventType') eventType?: string,
    @Query('severity') severity?: 'info' | 'warning' | 'error' | 'critical',
    @Query('platform') platform?: 'douyin' | 'xiaohongshu' | 'wechat_channel',
    @Query('accountName') accountName?: string,
    @Query('taskId') taskId?: string,
    @Query('startTime') startTime?: string,
    @Query('endTime') endTime?: string,
  ) {
    return this.managementService.listEvents({
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
      eventType: eventType as never,
      severity,
      platform,
      accountName,
      taskId,
      startTime: startTime ? new Date(startTime) : undefined,
      endTime: endTime ? new Date(endTime) : undefined,
    });
  }

  // -------------------- 校准记录查询 --------------------

  @Get('calibrations')
  @ApiOperation({ summary: '校准记录列表', description: '分页查询数据校准记录，支持状态/平台/时间范围过滤' })
  async listCalibrations(
    @Query('page') page?: number,
    @Query('pageSize') pageSize?: number,
    @Query('status') status?: 'consistent' | 'divergent' | 'oauth_only' | 'cookie_only' | 'both_failed',
    @Query('platform') platform?: 'douyin' | 'xiaohongshu' | 'wechat_channel',
    @Query('accountName') accountName?: string,
    @Query('publishRecordId') publishRecordId?: string,
    @Query('startTime') startTime?: string,
    @Query('endTime') endTime?: string,
  ) {
    return this.managementService.listCalibrations({
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
      status,
      platform,
      accountName,
      publishRecordId,
      startTime: startTime ? new Date(startTime) : undefined,
      endTime: endTime ? new Date(endTime) : undefined,
    });
  }

  @Get('calibrations/:id')
  @ApiOperation({ summary: '校准记录详情' })
  async getCalibration(@Param('id') id: string) {
    return this.managementService.getCalibration(id);
  }

  // -------------------- 发布记录查询（追踪降级事件） --------------------

  @Get('publish-records')
  @ApiOperation({ summary: 'Cookie 桥接层发布记录列表', description: '查询所有通过 Cookie 桥接层处理的发布任务，追踪降级事件' })
  async listPublishRecords(
    @Query('page') page?: number,
    @Query('pageSize') pageSize?: number,
    @Query('platform') platform?: 'douyin' | 'xiaohongshu' | 'wechat_channel',
    @Query('accountName') accountName?: string,
    @Query('status') status?: 'pending' | 'running' | 'success' | 'failed' | 'timeout' | 'retrying',
    @Query('publishSource') publishSource?: 'oauth' | 'cookie' | 'cookie_only',
    @Query('startTime') startTime?: string,
    @Query('endTime') endTime?: string,
  ) {
    return this.managementService.listPublishRecords({
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
      platform,
      accountName,
      status,
      publishSource,
      startTime: startTime ? new Date(startTime) : undefined,
      endTime: endTime ? new Date(endTime) : undefined,
    });
  }

  // -------------------- 指标汇总 --------------------

  @Get('metrics')
  @ApiOperation({ summary: 'Cookie 桥接层全局指标', description: '仪表盘用：Cookie 状态分布、事件统计、降级次数、校准告警' })
  async getMetrics() {
    return this.managementService.getMetrics();
  }
}
