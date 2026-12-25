import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
  NotFoundException,
  Res,
  BadRequestException,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { ContentService } from './content.service';
import { ContentAggregateService, type AdaptContentDto } from './services/content-aggregate.service';
import { ContentBatchService } from './services/content-batch.service';
import { streamCsvResponse, formatCsvDate } from '../../common/utils/csv-stream.util';
import { CreateContentDto } from './dto/create-content.dto';
import { UpdateContentDto } from './dto/update-content.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';

@ApiTags('内容管理')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('data:own_accounts')
@Controller('content')
export class ContentController {
  constructor(
    private readonly contentService: ContentService,
    private readonly aggregateService: ContentAggregateService,
    private readonly batchService: ContentBatchService,
  ) { }

  @Post()
  @RequirePermissions('content.create')
  @ApiOperation({ summary: '创建内容' })
  async create(@Body() dto: CreateContentDto, @CurrentUser() user: AuthenticatedUser) {
    return this.contentService.create(dto, user.id);
  }

  @Get()
  @ApiOperation({ summary: '获取内容列表' })
  async findAll(
    @CurrentUser() user: AuthenticatedUser,
    @Query('page') page = 1,
    @Query('pageSize') pageSize = 20,
    @Query('status') status?: string,
    @Query('contentType') contentType?: string,
    @Query('platform') platform?: string,
    @Query('keyword') keyword?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.contentService.findAll(Number(page), Number(pageSize), {
      status,
      contentType,
      platform,
      keyword,
      startDate,
      endDate,
    }, user);
  }

  @Get('export')
  @ApiOperation({ summary: '导出内容元数据 CSV（owner 口径；ids 为空导出全部可见）' })
  async exportContents(
    @Query('ids') ids: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const idList = (ids || '').split(',').map((s) => s.trim()).filter(Boolean);
    const items = await this.batchService.listForExport(idList, user);
    streamCsvResponse(res, `contents-${Date.now()}.csv`, ['内容ID', '标题', '类型', '平台', '状态', '话题', '发布时间', '创建时间'], items.map((c) => [c.id, c.title, c.contentType, c.platform || '', c.status, (c.hashtags || []).join(' '), formatCsvDate(c.publishedAt), formatCsvDate(c.createdAt)]));
  }


  @Get(':id')
  @ApiOperation({ summary: '获取内容详情' })
  async findById(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.contentService.findById(id, user);
  }

  @Put(':id')
  @RequirePermissions('content.edit')
  @ApiOperation({ summary: '更新内容' })
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateContentDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.contentService.update(id, dto, user);
  }

  @Delete(':id')
  @RequirePermissions('content.delete')
  @ApiOperation({ summary: '删除内容（软删除到回收站）' })
  async remove(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.contentService.remove(id, user);
  }

  @Post(':id/versions')
  @ApiOperation({ summary: '创建内容版本' })
  async createVersion(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body('changeSummary') changeSummary: string,
  ) {
    return this.contentService.createVersion(id, user, changeSummary || '手动创建版本');
  }

  @Get(':id/versions')
  @ApiOperation({ summary: '获取内容版本列表' })
  async getVersions(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.contentService.getVersions(id, user);
  }

  // 静态路由 /versions/compare 必须声明在参数路由 /versions/:version 之前，
  // 否则 :version 会捕获 "compare" 导致遮蔽（P1-01 修复）。
  @Get(':id/versions/compare')
  @ApiOperation({ summary: '比较两个版本' })
  async compareVersions(
    @Param('id') id: string,
    @Query('versionA') versionA: number,
    @Query('versionB') versionB: number,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.contentService.compareVersions(id, Number(versionA), Number(versionB), user);
  }

  @Get(':id/versions/:version')
  @ApiOperation({ summary: '获取内容特定版本' })
  async getVersion(
    @Param('id') id: string,
    @Param('version') version: number,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const versions = await this.contentService.getVersions(id, user);
    const target = versions.find((v) => v.versionNumber === Number(version));
    if (!target) {
      throw new NotFoundException(`版本 ${version} 不存在`);
    }
    return target;
  }

  @Get(':id/stats')
  @ApiOperation({ summary: '获取内容统计数据' })
  async getContentStats(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.contentService.getContentStats(id, user);
  }

  // ============ Task 2.2：聚合详情 / 多平台适配 / 批量操作（H-04） ============

  @Get(':id/aggregated')
  @ApiOperation({ summary: '获取内容聚合详情（内容+版本+统计+发布记录+审核记录）' })
  async getAggregatedDetail(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.aggregateService.getAggregatedDetail(id, user);
  }

  @Post('adapt')
  @ApiOperation({ summary: '多平台适配（确定性模板转换，不落库；确认后走既有创建端点落库）' })
  async adaptContent(@Body() dto: AdaptContentDto, @CurrentUser() user: AuthenticatedUser) {
    if (!dto || typeof dto.contentId !== 'string') {
      throw new BadRequestException('contentId 必填');
    }
    return this.aggregateService.adaptContent(dto, user);
  }

  @Post('batch-delete')
  @RequirePermissions('content.delete')
  @ApiOperation({ summary: '批量删除内容（默认走回收站；permanent=true 彻底删除）' })
  async batchDelete(
    @Body() body: { ids?: string[]; permanent?: boolean },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    if (!Array.isArray(body.ids) || body.ids.length === 0) {
      throw new BadRequestException('ids 不能为空');
    }
    return this.batchService.batchDelete(body.ids, user, Boolean(body.permanent));
  }

  @Post('batch-tag')
  @RequirePermissions('content.edit')
  @ApiOperation({ summary: '批量打标签（mode=add 合并 / replace 覆盖 / remove 移除）' })
  async batchTag(
    @Body() body: { ids?: string[]; tags?: string[]; mode?: 'add' | 'replace' | 'remove' },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    if (!Array.isArray(body.ids) || body.ids.length === 0) {
      throw new BadRequestException('ids 不能为空');
    }
    if (!Array.isArray(body.tags) || body.tags.length === 0) {
      throw new BadRequestException('tags 不能为空');
    }
    return this.batchService.batchTag(body.ids, body.tags, body.mode === 'replace' || body.mode === 'remove' ? body.mode : 'add', user);
  }

}
