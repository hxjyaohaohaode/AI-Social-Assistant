import {
  Controller,
  Post,
  Get,
  Patch,
  Body,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { ReviewService } from './review.service';
import { SubmitReviewDto, ReviewActionDto } from './review.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import {
  RequirePermissions,
  RequireOperation,
} from '../auth/decorators/permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

/**
 * 审核质检控制器
 * 路由前缀：/api/review
 * 支撑 12 步闭环中「审核质检」环节的 API 入口
 */
@ApiTags('审核质检')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('operation:review_content')
@Controller('review')
export class ReviewController {
  constructor(private readonly reviewService: ReviewService) { }

  @Post('submit')
  @ApiOperation({ summary: '提交内容审核' })
  async submit(
    @CurrentUser() user: { id: string },
    @Body() dto: SubmitReviewDto,
  ) {
    return this.reviewService.submit(user.id, dto);
  }

  @Get('pending')
  @ApiOperation({ summary: '查询待审核列表' })
  @ApiQuery({ name: 'platform', required: false })
  @ApiQuery({ name: 'status', required: false })
  @ApiQuery({ name: 'stage', required: false, enum: ['first', 'second', 'final'] })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'pageSize', required: false })
  async listPending(
    @Query('platform') platform?: string,
    @Query('status') status?: string,
    @Query('stage') stage?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.reviewService.listPending({
      platform,
      status,
      stage,
      page: page ? parseInt(page, 10) : 1,
      pageSize: pageSize ? parseInt(pageSize, 10) : 20,
    });
  }

  @Get('my')
  @ApiOperation({ summary: '查询我的审核任务' })
  async listMy(
    @CurrentUser() user: { id: string },
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.reviewService.listByUser(user.id, {
      status,
      page: page ? parseInt(page, 10) : 1,
      pageSize: pageSize ? parseInt(pageSize, 10) : 20,
    });
  }

  @Get('pending-count')
  @ApiOperation({ summary: '获取待审核内容数量' })
  async getPendingCount() {
    const count = await this.reviewService.getPendingCount();
    return { count };
  }

  @Get(':id')
  @ApiOperation({ summary: '查询审核详情' })
  async findOne(@Param('id') id: string) {
    return this.reviewService.findOne(id);
  }

  @Post(':id/ai-review')
  @ApiOperation({ summary: '手动触发 AI 审核' })
  async triggerAiReview(@Param('id') id: string) {
    return this.reviewService.runAiReview(id);
  }

  @Post(':id/approve')
  @RequirePermissions('review.approve')
  // RequireOperation 补回类级 operation:review_content 检查（AND），
  // 保持迁移前"全局守卫(类级码) + 旧守卫(方法级码)"串联校验的原始语义
  @RequireOperation('operation:review_content')
  @ApiOperation({ summary: '人工审核通过' })
  async approve(
    @CurrentUser() user: { id: string },
    @Param('id') id: string,
    @Body() dto: ReviewActionDto,
  ) {
    return this.reviewService.approve(id, user.id, dto);
  }

  @Post(':id/reject')
  @RequirePermissions('review.reject')
  // 同 approve：RequireOperation 保持类级 operation:review_content 的 AND 校验
  @RequireOperation('operation:review_content')
  @ApiOperation({ summary: '人工审核驳回' })
  async reject(
    @CurrentUser() user: { id: string },
    @Param('id') id: string,
    @Body() dto: ReviewActionDto,
  ) {
    return this.reviewService.reject(id, user.id, dto);
  }

  @Post(':id/regenerate')
  @RequirePermissions('review.regenerate')
  // 同 approve/reject：RequireOperation 保持类级 operation:review_content 的 AND 校验
  @RequireOperation('operation:review_content')
  @ApiOperation({ summary: '打回重生成（打回 + AI 生成修改指导 + 通知创作者）' })
  async regenerate(
    @CurrentUser() user: { id: string },
    @Param('id') id: string,
    @Body() dto: { comment?: string },
  ) {
    return this.reviewService.regenerate(id, user.id, dto);
  }
}
