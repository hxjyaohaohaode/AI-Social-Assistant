import {
    Controller,
    Get,
    Post,
    Delete,
    Body,
    Param,
    Query,
    UseGuards,
    Logger,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { CompetitorMonitorService } from './services/competitor-monitor.service';
import { SentimentAlertService } from './services/sentiment-alert.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import {
    AddCompetitorDto,
    ListCompetitorsQueryDto,
    GenerateAnalysisDto,
    ListAlertsQueryDto,
    HandleAlertDto,
    MonitorSentimentDto,
} from './dto/competitor.dto';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';

/**
 * 竞品监测控制器（Task 1.7）。
 *
 * 路由前缀：/api/competitor
 * 全部接口需 JWT 认证（除路由显式 @Public()）
 *
 * 信息时效：截至 2026-07-18
 */
@ApiTags('竞品监测')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('analytics:view')
@Controller('competitor')
export class CompetitorMonitorController {
    private readonly logger = new Logger(CompetitorMonitorController.name);

    constructor(
        private readonly monitorService: CompetitorMonitorService,
        private readonly alertService: SentimentAlertService,
    ) { }

    // ============ 竞品账号管理 ============

    @Post('accounts')
    @ApiOperation({ summary: '添加竞品账号' })
    async addCompetitor(
        @Body() dto: AddCompetitorDto,
        @CurrentUser() user: { id: string },
    ) {
        return this.monitorService.addCompetitor(
            dto.platform,
            dto.accountId,
            user.id,
            { nickname: dto.nickname, avatar: dto.avatar },
        );
    }

    @Get('accounts')
    @ApiOperation({ summary: '竞品账号列表（仅本人添加）' })
    @ApiQuery({ name: 'page', required: false })
    @ApiQuery({ name: 'pageSize', required: false })
    @ApiQuery({ name: 'platform', required: false })
    @ApiQuery({ name: 'status', required: false })
    @ApiQuery({ name: 'keyword', required: false })
    async listCompetitors(
        @Query() query: ListCompetitorsQueryDto,
        @CurrentUser() user: { id: string; roleCodes?: string[] },
    ) {
        return this.monitorService.listCompetitors(query, user);
    }

    @Delete('accounts/:id')
    @ApiOperation({ summary: '移除竞品账号（软删除，仅本人添加）' })
    async removeCompetitor(
        @Param('id') id: string,
        @CurrentUser() user: { id: string; roleCodes?: string[] },
    ) {
        await this.monitorService.removeCompetitor(id, user);
        return { success: true, message: '已移除' };
    }

    @Post('accounts/:id/crawl')
    @ApiOperation({ summary: '触发抓取竞品最新数据（仅本人添加）' })
    async crawlCompetitor(
        @Param('id') id: string,
        @CurrentUser() user: { id: string; roleCodes?: string[] },
    ) {
        return this.monitorService.crawlCompetitorData(id, user);
    }

    // ============ 分析报告 ============

    @Get('accounts/:id/analysis')
    @ApiOperation({ summary: '获取分析报告列表（仅本人添加的竞品）' })
    @ApiQuery({ name: 'type', required: false, enum: ['content_stats', 'strategy_reverse', 'trend'] })
    async listAnalyses(
        @Param('id') id: string,
        @CurrentUser() user: { id: string; roleCodes?: string[] },
        @Query('type') type?: 'content_stats' | 'strategy_reverse' | 'trend',
    ) {
        return this.monitorService.listAnalyses(id, type, user);
    }

    @Post('accounts/:id/analyze')
    @ApiOperation({ summary: '生成新分析报告（仅本人添加的竞品）' })
    async generateAnalysis(
        @Param('id') id: string,
        @Body() dto: GenerateAnalysisDto,
        @CurrentUser() user: { id: string; roleCodes?: string[] },
    ) {
        return this.monitorService.generateReport(id, dto.type, user);
    }

    // ============ 舆情预警 ============

    @Get('alerts')
    @ApiOperation({ summary: '舆情预警列表' })
    @ApiQuery({ name: 'page', required: false })
    @ApiQuery({ name: 'pageSize', required: false })
    @ApiQuery({ name: 'alertType', required: false })
    @ApiQuery({ name: 'severity', required: false })
    @ApiQuery({ name: 'status', required: false })
    @ApiQuery({ name: 'platform', required: false })
    async listAlerts(@Query() query: ListAlertsQueryDto) {
        return this.alertService.listAlerts(query);
    }

    @Post('alerts/:id/handle')
    @ApiOperation({ summary: '处理预警（handled/ignored）' })
    async handleAlert(
        @Param('id') id: string,
        @Body() dto: HandleAlertDto,
        @CurrentUser() user: { id: string },
    ) {
        return this.alertService.handleAlert(id, dto.action, user.id);
    }

    @Post('sentiment/monitor')
    @ApiOperation({ summary: '触发关键词舆情监控' })
    async monitorSentiment(@Body() dto: MonitorSentimentDto) {
        return this.alertService.monitorSentiment(dto.keyword, dto.platform);
    }

    @Post('sentiment/detect')
    @ApiOperation({ summary: '检测文本负面情绪（返回 score 与 sentiment）' })
    async detectSentiment(@Body() body: { content: string }) {
        return this.alertService.detectNegativeSentiment(body.content);
    }
}
