import {
  Controller,
  Post,
  Get,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { TopicPlannerService } from './topic-planner.service';
import { CreateTopicDto, RecommendTopicsDto, UpdateTopicStatusDto, GenerateFromHotspotsDto, CreateTopicFromInsightDto } from './topic-planner.dto';
import { AnalyzeViralDto, GenerateVariantsDto } from './dto/viral-replicator.dto';
import { CreateMixcutDto } from './dto/create-mixcut.dto';
import { ViralAnalyzerService } from './services/viral-analyzer.service';
import { MixcutService } from './services/mixcut.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';

/**
 * 选题规划控制器
 * 路由前缀：/api/topics
 *
 * 设计意图：
 *   原属三个独立模块（topic-planner 选题规划、viral-replicator 爆款复刻、mixcut 智能混剪），
 *   现合并为统一的"选题规划"控制器：
 *     - 选题核心能力（recommend/create/list/...）：支撑 12 步闭环中「选题规划」环节
 *     - 爆款分析（viral-analyze/viral-generate/viral-analyses/:id）：作为选题参考工具
 *     - 智能混剪（mixcut/create/mixcut/tasks/...）：作为内容创作工具
 *
 * 路由顺序注意：
 *   动态路由 `@Get(':id')` 必须放在所有静态路径路由之后，否则会拦截 `viral-analyses/:id`、
 *   `mixcut/tasks` 等路径。新增的 viral-* 与 mixcut/* 路由全部在 `@Get(':id')` 之前声明。
 */
@ApiTags('选题规划')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('menu:topic_planner')
@Controller('topics')
export class TopicPlannerController {
  constructor(
    private readonly topicPlannerService: TopicPlannerService,
    private readonly viralAnalyzerService: ViralAnalyzerService,
    private readonly mixcutService: MixcutService,
  ) { }

  @Post('recommend')
  @ApiOperation({ summary: 'AI 推荐选题' })
  async recommend(
    @CurrentUser() user: { id: string },
    @Body() dto: RecommendTopicsDto,
  ) {
    return this.topicPlannerService.recommend(user.id, dto);
  }

  /**
   * Task 11.1: 基于采集热点生成选题建议
   * 路由：POST /api/topics/generate-from-hotspots
   *
   * 设计意图：
   *   - 接收 hotspotIds 数组，调用 LLM 生成 5-10 个选题建议
   *   - 生成的选题持久化到 topic 表（source='ai_recommend'），支撑 Task 11.3 历史复用
   *   - 每个选题包含标题/角度/平台/预期效果/参考
   */
  @Post('generate-from-hotspots')
  @ApiOperation({ summary: '基于采集热点生成选题建议（Task 11.1）' })
  async generateFromHotspots(
    @CurrentUser() user: { id: string },
    @Body() dto: GenerateFromHotspotsDto,
  ) {
    return this.topicPlannerService.generateFromHotspots(user.id, dto);
  }

  @Post()
  @ApiOperation({ summary: '手动创建选题' })
  async create(
    @CurrentUser() user: { id: string },
    @Body() dto: CreateTopicDto,
  ) {
    return this.topicPlannerService.create(user.id, dto);
  }

  @Get()
  @ApiOperation({ summary: '查询选题列表' })
  @ApiQuery({ name: 'platform', required: false })
  @ApiQuery({ name: 'status', required: false })
  @ApiQuery({ name: 'keyword', required: false })
  @ApiQuery({ name: 'source', required: false })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'pageSize', required: false })
  async list(
    @CurrentUser() user: { id: string },
    @Query('platform') platform?: string,
    @Query('status') status?: string,
    @Query('keyword') keyword?: string,
    @Query('source') source?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.topicPlannerService.list(user.id, {
      platform,
      status,
      keyword,
      source,
      page: page ? parseInt(page, 10) : 1,
      pageSize: pageSize ? parseInt(pageSize, 10) : 20,
    });
  }

  /**
   * Task 8.2: 查询数据洞察驱动的选题建议
   * 路由：GET /api/topics/insight-based
   *
   * 设计意图：专门用于选题策划页"数据驱动建议"区域，
   * 仅返回 source='data_insight' 的选题，与手动创建/AI 推荐选题区分展示
   */
  @Get('insight-based')
  @ApiOperation({ summary: '查询数据洞察驱动的选题建议' })
  @ApiQuery({ name: 'platform', required: false })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'pageSize', required: false })
  async listInsightBased(
    @CurrentUser() user: { id: string },
    @Query('platform') platform?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.topicPlannerService.listInsightBasedTopics(user.id, {
      platform,
      page: page ? parseInt(page, 10) : 1,
      pageSize: pageSize ? parseInt(pageSize, 10) : 20,
    });
  }

  /**
   * Task 17.3: 基于数据洞察显式创建选题
   * 路由：POST /api/topics/from-insight
   *
   * 设计意图：
   *   - 供前端"数据驱动建议"卡片中的"采纳为选题"按钮显式调用
   *   - 与 InsightsService 内部自动调用 createTopicFromInsight 互补
   *   - 支持手动补充选题信息（标题/描述/平台/关键词等）
   *   - 包含洞察元数据，用于溯源到具体数据来源内容
   */
  @Post('from-insight')
  @ApiOperation({ summary: '基于数据洞察显式创建选题（Task 17.3）' })
  async createFromInsight(
    @CurrentUser() user: { id: string },
    @Body() dto: CreateTopicFromInsightDto,
  ) {
    return this.topicPlannerService.createTopicFromInsight(user.id, dto);
  }

  // ============ 爆款分析（原 viral-replicator 模块，作为选题参考工具） ============

  /**
   * 分析爆款内容结构
   * 路由：POST /api/topics/viral-analyze
   *
   * 设计意图：
   *   接收竞品内容链接与目标平台，调用 LLM 拆解爆款的钩子/痛点/解决方案/CTA 与风格。
   *   分析结果持久化到 viral_analyses 表，可被后续选题推荐（recommend）通过 viralAnalysisId 引用。
   */
  @Post('viral-analyze')
  @ApiOperation({ summary: '分析爆款内容结构（作为选题参考）' })
  async analyzeViral(
    @CurrentUser() user: { id: string },
    @Body() dto: AnalyzeViralDto,
  ) {
    return this.viralAnalyzerService.analyze(user.id, dto);
  }

  /**
   * 基于爆款分析结果生成变体
   * 路由：POST /api/topics/viral-generate
   *
   * 设计意图：
   *   读取已有爆款分析记录，让 LLM 生成保持结构但替换内容的变体脚本。
   *   生成的变体写入 analysis.variants 字段，供前端展示或作为创作素材。
   */
  @Post('viral-generate')
  @ApiOperation({ summary: '基于爆款分析生成变体脚本（仅本人分析记录）' })
  async generateViralVariants(
    @CurrentUser() user: { id: string },
    @Body() dto: GenerateVariantsDto,
  ) {
    return this.viralAnalyzerService.generateVariants(dto, user.id);
  }

  /**
   * 查询爆款分析详情
   * 路由：GET /api/topics/viral-analyses/:id
   *
   * 设计意图：
   *   供前端展示分析报告（结构/风格/标签/变体），并支持在选题创建页关联爆款分析。
   *   注意：此路由必须在 `@Get(':id')` 之前声明，否则 `viral-analyses` 会被当作选题 ID 匹配。
   */
  @Get('viral-analyses/:id')
  @ApiOperation({ summary: '查询爆款分析详情（仅本人分析记录）' })
  async findViralAnalysis(
    @CurrentUser() user: { id: string },
    @Param('id') id: string,
  ) {
    return this.viralAnalyzerService.findOne(id, user.id);
  }

  // ============ 智能混剪（原 mixcut 模块，作为内容创作工具） ============

  /**
   * 创建混剪任务
   * 路由：POST /api/topics/mixcut/create
   *
   * 设计意图：
   *   接收素材 ID 列表、目标平台、风格、数量、时长范围等参数，创建混剪任务并入队异步处理。
   *   任务由 MixcutProcessor 消费，调用 AI 视频生成 Provider 逐段生成并 FFmpeg 拼接。
   */
  @Post('mixcut/create')
  @ApiOperation({ summary: '创建智能混剪任务' })
  async createMixcut(
    @CurrentUser() user: { id: string },
    @Body() dto: CreateMixcutDto,
  ) {
    return this.mixcutService.create(user.id, dto);
  }

  /**
   * 查询混剪任务状态
   * 路由：GET /api/topics/mixcut/tasks/:id
   *
   * 设计意图：
   *   供前端轮询任务进度。返回的 status 包含 queued/processing/completed/failed，
   *   completed 状态下 result 字段含生成的视频列表与分镜计划。
   *   注意：此路由必须在 `@Get(':id')` 之前声明，避免路径被选题 ID 匹配。
   */
  @Get('mixcut/tasks/:id')
  @ApiOperation({ summary: '查询混剪任务状态' })
  async findMixcutTask(
    @Param('id') id: string,
    @CurrentUser() user: { id: string; roleCodes?: string[] },
  ) {
    return this.mixcutService.findOne(id, user);
  }

  /**
   * 查询混剪任务列表
   * 路由：GET /api/topics/mixcut/tasks
   *
   * 设计意图：
   *   返回当前用户的混剪任务历史，支持分页。
   *   注意：此路由必须在 `@Get(':id')` 之前声明，避免 `mixcut` 被当作选题 ID 匹配。
   */
  @Get('mixcut/tasks')
  @ApiOperation({ summary: '查询我的混剪任务列表' })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  async listMixcutTasks(
    @CurrentUser() user: { id: string },
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.mixcutService.findAllByUser(
      user.id,
      page ? Number(page) : 1,
      limit ? Number(limit) : 20,
    );
  }

  @Get(':id')
  @ApiOperation({ summary: '查询选题详情' })
  async findOne(
    @CurrentUser() user: { id: string },
    @Param('id') id: string,
  ) {
    return this.topicPlannerService.findOne(id, user.id);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: '更新选题状态' })
  async updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateTopicStatusDto,
    @CurrentUser() user: { id: string; roleCodes?: string[] },
  ) {
    return this.topicPlannerService.updateStatus(id, dto, user);
  }

  @Delete(':id')
  @ApiOperation({ summary: '删除选题' })
  async remove(
    @Param('id') id: string,
    @CurrentUser() user: { id: string; roleCodes?: string[] },
  ) {
    await this.topicPlannerService.remove(id, user);
    return { deleted: true };
  }
}
