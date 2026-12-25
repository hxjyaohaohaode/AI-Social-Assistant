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
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { CollectionService } from './services/collection.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';

@ApiTags('内容采集')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('menu:collection')
@Controller('collection')
export class CollectionController {
  constructor(private readonly collectionService: CollectionService) { }

  @Post('tasks')
  @ApiOperation({ summary: '创建采集任务' })
  async createTask(
    @Body() data: Record<string, unknown>,
    @CurrentUser() user: { id: string },
  ) {
    return this.collectionService.createTask(
      data as Partial<import('./entities/collection-task.entity').CollectionTaskEntity>,
      user.id,
    );
  }

  @Get('tasks')
  @ApiOperation({ summary: '获取采集任务列表（仅本人）' })
  async findAllTasks(
    @Query('page') page = 1,
    @Query('pageSize') pageSize = 20,
    @CurrentUser() user: { id: string; roleCodes?: string[] },
  ) {
    return this.collectionService.findAllTasks(Number(page), Number(pageSize), user);
  }

  @Get('tasks/:id')
  @ApiOperation({ summary: '获取采集任务详情（仅本人）' })
  async findTaskById(
    @Param('id') id: string,
    @CurrentUser() user: { id: string; roleCodes?: string[] },
  ) {
    return this.collectionService.findTaskById(id, user);
  }

  @Put('tasks/:id')
  @ApiOperation({ summary: '更新采集任务（仅本人，白名单字段）' })
  async updateTask(
    @Param('id') id: string,
    @Body() data: Record<string, unknown>,
    @CurrentUser() user: { id: string; roleCodes?: string[] },
  ) {
    return this.collectionService.updateTask(
      id,
      data as Partial<import('./entities/collection-task.entity').CollectionTaskEntity>,
      user,
    );
  }

  @Delete('tasks/:id')
  @ApiOperation({ summary: '删除采集任务（仅本人）' })
  async removeTask(
    @Param('id') id: string,
    @CurrentUser() user: { id: string; roleCodes?: string[] },
  ) {
    return this.collectionService.removeTask(id, user);
  }

  @Post('tasks/:id/execute')
  @ApiOperation({ summary: '执行采集任务（仅本人）' })
  async executeCollection(
    @Param('id') id: string,
    @CurrentUser() user: { id: string; roleCodes?: string[] },
  ) {
    return this.collectionService.executeCollection(id, user);
  }

  @Get('tasks/:id/contents')
  @ApiOperation({ summary: '获取采集内容列表（仅本人任务）' })
  async getCollectedContents(
    @Param('id') id: string,
    @Query('page') page = 1,
    @Query('pageSize') pageSize = 20,
    @CurrentUser() user: { id: string; roleCodes?: string[] },
  ) {
    return this.collectionService.getCollectedContents(id, Number(page), Number(pageSize), user);
  }

  @Get('results')
  @ApiOperation({ summary: '获取采集结果汇总' })
  async getResults(
    @Query('taskId') taskId?: string,
    @Query('platform') platform?: string,
    @Query('page') page = 1,
    @Query('pageSize') pageSize = 20,
    @Query('keyword') keyword?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.collectionService.getResults(taskId, platform, Number(page), Number(pageSize), {
      keyword,
      startDate,
      endDate,
    });
  }

  @Get('results/:id')
  @ApiOperation({ summary: '获取采集内容详情（用于选题/创作引用，仅本人任务）' })
  async getResultById(
    @Param('id') id: string,
    @CurrentUser() user: { id: string; roleCodes?: string[] },
  ) {
    return this.collectionService.findContentById(id, user);
  }

  @Get('trend')
  @ApiOperation({ summary: '获取采集趋势数据' })
  async getTrend(@Query('days') days = 7) {
    return this.collectionService.getTrend(Number(days));
  }

  @Get('sentiment-summary')
  @ApiOperation({ summary: '获取情感分析汇总' })
  async getSentimentSummary(@Query('taskId') taskId?: string) {
    return this.collectionService.getSentimentSummary(taskId);
  }
}
