import {
    Controller,
    Get,
    Post,
    Param,
    Body,
    Query,
    NotFoundException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { AutoReviewService } from './auto-review.service';
import { ReviewRequestDto, ReviewReportQueryDto } from './auto-review.dto';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';

/**
 * 自动审片控制器（Task 26）
 *
 * 端点：
 * - POST /auto-review/review        执行审片
 * - GET  /auto-review/reports/:id   获取单个报告
 * - GET  /auto-review/reports       分页查询报告列表
 *
 * 鉴权：全局 JwtAuthGuard，user.id 通过 @CurrentUser 注入（此处未使用但保留扩展点）
 */
@ApiTags('自动审片')
@ApiBearerAuth()
@RequirePermissions('operation:review_content')
@Controller('auto-review')
export class AutoReviewController {
    constructor(private readonly autoReviewService: AutoReviewService) { }

    @Post('review')
    @ApiOperation({ summary: '执行自动审片（五维度评分）' })
    async review(@Body() dto: ReviewRequestDto) {
        return this.autoReviewService.reviewAsset(dto);
    }

    @Get('reports/:id')
    @ApiOperation({ summary: '获取审片报告详情' })
    async getReport(@Param('id') id: string) {
        const report = await this.autoReviewService.getReport(id);
        if (!report) throw new NotFoundException(`报告 ${id} 不存在`);
        return report;
    }

    @Get('reports')
    @ApiOperation({ summary: '分页查询审片报告列表' })
    async listReports(@Query() query: ReviewReportQueryDto) {
        const page = query.page || 1;
        const pageSize = query.pageSize || 20;
        return this.autoReviewService.listReports(page, pageSize, {
            assetId: query.assetId,
            platform: query.platform,
        });
    }
}
