import { Controller, Post, Get, Put, Body, Query, Param, UseGuards, Res, BadRequestException } from '@nestjs/common';
import type { Response } from 'express';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { LeadEngineService } from './lead-engine.service';
import { LeadAggregationService } from './services/lead-aggregation.service';
import { LeadScoringService } from './services/lead-scoring.service';
import { LeadAutoConversionService } from './services/lead-auto-conversion.service';
import { LeadCollectionService, LeadCollectFilter } from './services/lead-collection.service';
import { LeadSourceType } from './lead.entity';
import { LeadBatchService } from './services/lead-batch.service';
import { streamCsvResponse, formatCsvDate } from '../../common/utils/csv-stream.util';
import {
  CaptureLeadDto,
  ScoreLeadDto,
  AssignLeadDto,
  QueryLeadsDto,
  CaptureFromDmDto,
  CaptureFromFormDto,
  BatchCaptureDmDto,
  AutoConversionConfigDto,
} from './lead-engine.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';

/**
 * 批量入口防护常量（2026-08-23 P2）：
 * 采集/聚合类 POST 入口限流收紧到 10 次/分钟（防爬虫灌库），
 * 批量 body 行数上限 200（防单请求放大写入）。
 *
 * Throttler name 说明：本项目的 CustomThrottlerGuard 仅注册 'get'/'mutate'
 * 两个命名 throttler，@Throttle 的 'default' 键不会命中任何桶，
 * 故按仓库既有口径使用 mutate 键覆盖。
 */
const CAPTURE_THROTTLE = { mutate: { limit: 10, ttl: 60000 } } as const;
const MAX_BATCH_ROWS = 200;

function assertBatchSize(items: unknown[] | undefined, name: string): void {
  if (items && items.length > MAX_BATCH_ROWS) {
    throw new BadRequestException(`${name} 单次最多 ${MAX_BATCH_ROWS} 条（当前 ${items.length} 条）`);
  }
}

/**
 * AI 获客引擎控制器
 * 路由前缀：/api/leads
 * 支撑 12 步闭环中「线索捕获」与「自动转化」环节
 *
 * Task 19 新增端点：
 *   - POST /leads/collect          手动触发采集（SubTask 19.1）
 *   - POST /leads/:id/score        多维 AI 评分（SubTask 19.2，与现有 :id/score-enhanced 互补）
 *   - POST /leads/batch-score      批量多维评分（SubTask 19.2，与现有 score/batch 互补）
 *   - POST /leads/:id/auto-assign  自动分配给销售人员（SubTask 19.3）
 *   - GET  /leads/statistics       按状态/来源/分配人统计（SubTask 19.3）
 */
@ApiTags('AI获客引擎')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('menu:lead_engine')
@Controller('leads')
export class LeadEngineController {
  constructor(
    private readonly leadEngineService: LeadEngineService,
    private readonly aggregationService: LeadAggregationService,
    private readonly scoringService: LeadScoringService,
    private readonly autoConversionService: LeadAutoConversionService,
    private readonly collectionService: LeadCollectionService,
    private readonly batchService: LeadBatchService,
  ) { }

  // ============ 基础线索接口 ============

  @Post('capture')
  @Throttle(CAPTURE_THROTTLE)
  @ApiOperation({ summary: '捕获线索' })
  async capture(@Body() dto: CaptureLeadDto) {
    return this.leadEngineService.capture(dto);
  }

  @Post('score')
  @ApiOperation({ summary: 'AI评分线索（基础）' })
  async score(
    @Body() dto: ScoreLeadDto,
    @CurrentUser() user: { id: string; permissions?: readonly string[] },
  ) {
    return this.leadEngineService.score(dto.leadId, user);
  }

  @Post(':id/assign')
  @ApiOperation({ summary: '分配线索' })
  async assign(
    @Param('id') id: string,
    @Body() dto: Omit<AssignLeadDto, 'leadId'>,
    @CurrentUser() user: { id: string; permissions?: readonly string[] },
  ) {
    return this.leadEngineService.assign({ leadId: id, assignedTo: dto.assignedTo }, user);
  }

  // ============ Task 2.2：批量操作（H-04；静态路由置于 :id 之前防遮蔽） ============

  @Get('export')
  @ApiOperation({ summary: '导出线索元数据 CSV（owner 口径；ids 为空导出全部可见）' })
  async exportLeads(
    @Query('ids') ids: string | undefined,
    @CurrentUser() user: { id: string; permissions?: readonly string[] },
    @Res() res: Response,
  ) {
    const idList = (ids || '').split(',').map((s) => s.trim()).filter(Boolean);
    const items = await this.batchService.listForExport(idList, user);
    streamCsvResponse(res, `leads-${Date.now()}.csv`, ['线索ID', '平台', '来源', '联系方式', '评分', '分级', '意向', '状态', '分配给', '创建时间'], items.map((l) => [l.id, l.platform, l.sourceType || l.source, l.contactInfo || '', l.score, l.grade, l.intent, l.status, l.assignedTo || '', formatCsvDate(l.createdAt)]));
  }

  @Post('batch-score-by-ids')
  @ApiOperation({ summary: '批量评分（按选中 IDs 精确评分，复用既有评分服务）' })
  async batchScoreByIds(
    @Body() body: { ids?: string[] },
    @CurrentUser() user: { id: string; permissions?: readonly string[] },
  ) {
    if (!Array.isArray(body.ids) || body.ids.length === 0) {
      throw new BadRequestException('ids 不能为空');
    }
    return this.batchService.batchScoreByIds(body.ids, user);
  }

  @Post('batch-assign')
  @ApiOperation({ summary: '批量分配（指定 userId 或负载均衡，复用既有 assignLead 链路）' })
  async batchAssign(
    @Body() body: { ids?: string[]; userId?: string },
    @CurrentUser() user: { id: string; permissions?: readonly string[] },
  ) {
    if (!Array.isArray(body.ids) || body.ids.length === 0) {
      throw new BadRequestException('ids 不能为空');
    }
    return this.batchService.batchAssign(body.ids, body.userId, user);
  }

  @Post('batch-status')
  @ApiOperation({ summary: '批量变更线索状态（owner 条件原子更新）' })
  async batchUpdateStatus(
    @Body() body: { ids?: string[]; status?: string },
    @CurrentUser() user: { id: string; permissions?: readonly string[] },
  ) {
    if (!Array.isArray(body.ids) || body.ids.length === 0) {
      throw new BadRequestException('ids 不能为空');
    }
    if (!body.status) {
      throw new BadRequestException('status 不能为空');
    }
    return this.batchService.batchUpdateStatus(body.ids, body.status, user);
  }
  @Get('unread-count')
  @ApiOperation({ summary: '获取未读线索数量' })
  async getUnreadCount(@CurrentUser() user: { id: string }) {
    const count = await this.leadEngineService.getUnreadCount(user.id);
    return { count };
  }

  // ============ Task 19 新增端点（静态路径，必须在 :id 之前） ============

  // Task 19.1: 手动触发线索采集
  @Post('collect')
  @Throttle(CAPTURE_THROTTLE)
  @ApiOperation({ summary: '手动触发线索采集（Task 19.1）' })
  async collectLeads(
    @Body() body: {
      platform: string;
      filter?: LeadCollectFilter;
      interactions: Array<{
        platformUserId: string;
        contentId?: string;
        sourceType: LeadSourceType;
        content: string;
        contactInfo?: Record<string, string>;
      }>;
    },
    @CurrentUser() user: { id: string },
  ) {
    assertBatchSize(body.interactions, 'interactions');
    return this.collectionService.collectLeadsFromPlatform(
      body.platform,
      body.filter || {},
      body.interactions,
      user.id,
    );
  }

  // Task 19.2: 多维 AI 评分（与现有 :id/score-enhanced 互补）
  @Post('batch-score')
  @ApiOperation({ summary: '批量多维 AI 评分（Task 19.2）' })
  @ApiQuery({ name: 'platform', required: false })
  @ApiQuery({ name: 'sourceType', required: false })
  @ApiQuery({ name: 'limit', required: false })
  async batchScoreMultiDim(
    @Query('platform') platform?: string,
    @Query('sourceType') sourceType?: string,
    @Query('limit') limit?: string,
  ) {
    return this.leadEngineService.batchScoreLeads({
      platform,
      sourceType,
      limit: limit ? Number(limit) : undefined,
    });
  }

  // Task 19.3: 线索统计
  @Get('statistics')
  @ApiOperation({ summary: '线索多维统计（Task 19.3）' })
  @ApiQuery({ name: 'days', required: false })
  async getStatistics(@Query('days') days = 30) {
    return this.collectionService.getStatistics(Number(days));
  }

  @Get(':id')
  @ApiOperation({ summary: '获取线索详情' })
  async findById(
    @Param('id') id: string,
    @CurrentUser() user: { id: string; permissions?: readonly string[] },
  ) {
    return this.leadEngineService.findById(id, user);
  }

  @Get()
  @ApiOperation({ summary: '查询线索列表' })
  async findAll(
    @Query() query: QueryLeadsDto,
    @CurrentUser() user: { id: string; permissions?: readonly string[] },
  ) {
    return this.leadEngineService.findAll(query, user);
  }

  @Put(':id/status')
  @ApiOperation({ summary: '更新线索状态' })
  async updateStatus(
    @Param('id') id: string,
    @Body() body: { status: string },
    @CurrentUser() user: { id: string; permissions?: readonly string[] },
  ) {
    return this.leadEngineService.updateStatus(id, body.status, user);
  }

  // Task 19.2: 单条线索多维 AI 评分
  @Post(':id/score')
  @ApiOperation({ summary: 'AI 多维评分：意向度/匹配度/转化概率（Task 19.2）' })
  async scoreMultiDim(
    @Param('id') id: string,
    @CurrentUser() user: { id: string; permissions?: readonly string[] },
  ) {
    return this.leadEngineService.scoreLead(id, undefined, user);
  }

  // 四维评分：意向度/购买力/紧迫性/匹配度（与多维评分互补，自动产出 A/B/C/D 分级）
  @Post(':id/score-four-dim')
  @ApiOperation({ summary: 'AI 四维评分：意向度/购买力/紧迫性/匹配度 + A/B/C/D 分级' })
  async scoreFourDim(
    @Param('id') id: string,
    @CurrentUser() user: { id: string; permissions?: readonly string[] },
  ) {
    return this.leadEngineService.scoreFourDimensions(id, user);
  }

  // Task 19.3: 自动分配给最合适销售人员
  @Post(':id/auto-assign')
  @ApiOperation({ summary: '自动分配线索给销售人员（Task 19.3）' })
  async autoAssign(
    @Param('id') id: string,
    @Body() body: { userId?: string; maxLoad?: number; candidateUserIds?: string[] },
    @CurrentUser() user: { id: string; permissions?: readonly string[] },
  ) {
    // owner 口径（H-1）：先按归属校验线索可见（越权/不存在统一 404），再执行分配
    await this.leadEngineService.findById(id, user);
    return this.collectionService.assignLead(id, body.userId, {
      maxLoad: body.maxLoad,
      candidateUserIds: body.candidateUserIds,
    });
  }

  // ============ 多渠道线索聚合接口 ============

  @Post('aggregate/dms')
  @Throttle(CAPTURE_THROTTLE)
  @ApiOperation({ summary: '从私信中聚合线索（批量）' })
  async aggregateDms(@Body() dto: BatchCaptureDmDto) {
    assertBatchSize(dto.messages, 'messages');
    return this.aggregationService.processDMs(
      dto.messages.map((m) => ({
        platform: m.platform,
        senderId: m.senderId,
        senderName: m.senderName,
        message: m.message,
        contentId: m.contentId,
      })),
    );
  }

  @Post('aggregate/forms')
  @Throttle(CAPTURE_THROTTLE)
  @ApiOperation({ summary: '从表单提交中聚合线索（批量）' })
  async aggregateForms(@Body() forms: CaptureFromFormDto[]) {
    assertBatchSize(forms, 'forms');
    return this.aggregationService.processForms(
      forms.map((f) => ({
        formSource: f.formSource,
        platform: f.platform,
        name: f.name,
        phone: f.phone,
        message: f.message,
        extraFields: f.extraFields,
      })),
    );
  }

  @Post('aggregate')
  @Throttle(CAPTURE_THROTTLE)
  @ApiOperation({ summary: '全渠道线索聚合（评论+私信+表单）' })
  async aggregateAll(@Body() body: {
    comments?: Array<Record<string, unknown>>;
    dms?: Array<Record<string, unknown>>;
    forms?: Array<Record<string, unknown>>;
  }) {
    assertBatchSize(body.comments, 'comments');
    assertBatchSize(body.dms, 'dms');
    assertBatchSize(body.forms, 'forms');
    return this.aggregationService.aggregateAll({
      comments: body.comments as Parameters<typeof this.aggregationService.aggregateAll>[0]['comments'],
      dms: body.dms as Parameters<typeof this.aggregationService.aggregateAll>[0]['dms'],
      forms: body.forms as Parameters<typeof this.aggregationService.aggregateAll>[0]['forms'],
    });
  }

  @Get('stats/channels')
  @ApiOperation({ summary: '渠道维度线索统计' })
  @ApiQuery({ name: 'days', required: false })
  async getChannelStats(@Query('days') days = 30) {
    return this.aggregationService.getChannelStats(Number(days));
  }

  @Get('stats/platforms')
  @ApiOperation({ summary: '平台维度线索统计' })
  @ApiQuery({ name: 'days', required: false })
  async getPlatformStats(@Query('days') days = 30) {
    return this.aggregationService.getPlatformStats(Number(days));
  }

  // ============ AI 线索评分接口 ============

  @Post(':id/score-enhanced')
  @ApiOperation({ summary: 'AI多维度评分（BANT模型：意图/需求/预算/权限/时机）' })
  async scoreEnhanced(
    @Param('id') id: string,
    @CurrentUser() user: { id: string; permissions?: readonly string[] },
  ) {
    return this.scoringService.scoreLead(id, user);
  }

  @Post('score/batch')
  @ApiOperation({ summary: '批量AI评分' })
  @ApiQuery({ name: 'platform', required: false })
  @ApiQuery({ name: 'source', required: false })
  @ApiQuery({ name: 'limit', required: false })
  async batchScore(
    @Query('platform') platform?: string,
    @Query('source') source?: string,
    @Query('limit') limit?: string,
  ) {
    return this.scoringService.batchScore({
      platform,
      source,
      limit: limit ? Number(limit) : undefined,
    });
  }

  // ============ 自动转化接口 ============

  @Post('auto-conversion/config')
  @ApiOperation({ summary: '设置自动转化配置' })
  async setAutoConversionConfig(
    @CurrentUser() user: { id: string },
    @Body() dto: AutoConversionConfigDto,
  ) {
    this.autoConversionService.setAutoConversionConfig({
      defaultAssignee: dto.defaultAssignee,
      scoreThreshold: dto.scoreThreshold,
      followUpChannel: dto.followUpChannel,
      priority: dto.priority,
      notify: dto.notify,
    });
    return { message: '自动转化配置已更新', configuredBy: user.id };
  }

  @Get('auto-conversion/config')
  @ApiOperation({ summary: '获取当前自动转化配置' })
  async getAutoConversionConfig() {
    return this.autoConversionService.getAutoConversionConfig();
  }

  @Post('auto-conversion/trigger')
  @ApiOperation({ summary: '手动触发自动转化' })
  async triggerAutoConversion(@Body() dto: AutoConversionConfigDto) {
    return this.autoConversionService.convertHighScoreLeads({
      defaultAssignee: dto.defaultAssignee,
      scoreThreshold: dto.scoreThreshold,
      followUpChannel: dto.followUpChannel,
      priority: dto.priority,
      notify: dto.notify,
    });
  }
}
