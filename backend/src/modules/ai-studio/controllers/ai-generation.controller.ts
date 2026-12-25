/**
 * AI 生成中心控制器
 *
 * 设计意图：
 *   1. 路由前缀 /api/ai-generation（全局前缀 /api + 本控制器 ai-generation）
 *   2. 同步接口：文本/图片/视频/混剪/爆款分析/历史查询/余额查询
 *   3. 异步生成接口（新增）：
 *      - POST /generate：投递异步生成任务，返回 jobId
 *      - GET /generate/status/:jobId：查询任务进度（0-100%）
 *      - DELETE /generate/:jobId：取消未完成的任务
 *   4. 异步接口通过 QueueService 投递到 BullMQ，由 AiGenerationProcessor 消费
 *
 * 信息时效：截至 2026-07-19
 */
import {
    Controller,
    Get,
    Post,
    Delete,
    Param,
    Body,
    Query,
    Sse,
    MessageEvent,
    Logger,
    NotFoundException,
    BadRequestException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { Observable } from 'rxjs';
import { AiGenerationService } from '../services/ai-generation.service';
import { AiHistoryService } from '../services/ai-history.service';
import { ApiBalanceService } from '../services/api-balance.service';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import {
    GenerateTextDto,
    GenerateImageDto,
    GenerateVideoDto,
    MixcutDto,
    ViralAnalyzeDto,
    HistoryQueryDto,
} from '../dto/ai-generation.dto';
import { AsyncGenerateDto } from '../dto/async-generate.dto';
import { QueueService } from '../../../queue/queue.service';
import {
    AiGenerationJobData,
    AiGenerationJobType,
} from '../../../queue/queues/ai-generation.queue';
import {
    resolveProviderByType,
    resolveModelNameByType,
    resolveResultTypeByType,
    extractPromptFromDto,
} from '../utils/generation-type-resolver';
import { RequirePermissions } from '../../auth/decorators/permissions.decorator';

@ApiTags('AI生成中心')
@ApiBearerAuth()
@RequirePermissions('menu:ai_studio')
@Controller('ai-generation')
export class AiGenerationController {
    private readonly logger = new Logger(AiGenerationController.name);

    constructor(
        private readonly generationService: AiGenerationService,
        private readonly historyService: AiHistoryService,
        private readonly balanceService: ApiBalanceService,
        private readonly queueService: QueueService,
    ) { }

    // ==================== 异步生成（新增） ====================

    @Post('generate')
    @ApiOperation({ summary: 'AI异步生成（投递到队列，返回jobId）' })
    async generateAsync(
        @Body() dto: AsyncGenerateDto,
        @CurrentUser() user: { id: string },
    ): Promise<{ jobId: string; historyId: string; status: string }> {
        // 预先创建历史记录（pending 状态），用于关联任务与结果
        const history = await this.historyService.create({
            userId: user.id,
            provider: resolveProviderByType(dto.type),
            modelName: resolveModelNameByType(dto.type),
            resultType: resolveResultTypeByType(dto.type),
            prompt: extractPromptFromDto(dto),
            parameters: dto.params as Record<string, unknown>,
        });

        // 投递任务到队列
        const jobData: AiGenerationJobData = {
            userId: user.id,
            type: dto.type as AiGenerationJobType,
            params: dto.params as Record<string, unknown>,
            historyId: history.id,
        };
        const { jobId } = await this.queueService.addAiGenerationJob(jobData);

        this.logger.log(
            `异步生成任务已投递: jobId=${jobId}, type=${dto.type}, userId=${user.id}, historyId=${history.id}`,
        );

        return { jobId, historyId: history.id, status: 'queued' };
    }

    @Get('generate/status/:jobId')
    @ApiOperation({ summary: '查询异步生成任务进度（0-100%）' })
    async getGenerateStatus(
        @Param('jobId') jobId: string,
        @CurrentUser() user: { id: string },
    ) {
        if (!jobId) {
            throw new BadRequestException('jobId 参数必填');
        }
        // 2026-08-22 越权修复：仅允许任务所有者查询
        return this.queueService.getJobStatus(jobId, user.id);
    }

    @Delete('generate/:jobId')
    @ApiOperation({ summary: '取消异步生成任务' })
    async cancelGenerate(
        @Param('jobId') jobId: string,
        @CurrentUser() user: { id: string },
    ) {
        if (!jobId) {
            throw new BadRequestException('jobId 参数必填');
        }
        // 2026-08-22 越权修复：仅允许任务所有者取消
        return this.queueService.cancelJob(jobId, user.id);
    }

    // ==================== 文本生成（同步） ====================

    @Post('text')
    @ApiOperation({ summary: 'AI文本生成（选题/文案/脚本/话术）' })
    async generateText(
        @Body() dto: GenerateTextDto,
        @CurrentUser() user: { id: string },
    ) {
        return this.generationService.generateText(dto, user.id);
    }

    @Sse('text/stream')
    @ApiOperation({ summary: 'AI文本生成（SSE流式，逐字输出）' })
    streamText(
        @Body() dto: GenerateTextDto,
        @CurrentUser() user: { id: string },
    ): Observable<MessageEvent> {
        return new Observable<MessageEvent>((subscriber) => {
            (async () => {
                try {
                    for await (const chunk of this.generationService.streamText(dto, user.id)) {
                        subscriber.next({ data: chunk });
                    }
                    subscriber.complete();
                } catch (err) {
                    this.logger.warn(`SSE 文本流式生成失败: ${(err as Error).message}`);
                    subscriber.error(err);
                }
            })();
        });
    }

    // ==================== 图片生成（同步） ====================

    @Post('image')
    @ApiOperation({ summary: 'AI图片生成（文生图/图生图）' })
    async generateImage(
        @Body() dto: GenerateImageDto,
        @CurrentUser() user: { id: string },
    ) {
        return this.generationService.generateImage(dto, user.id);
    }

    @Get('image/task/:taskId')
    @ApiOperation({ summary: '查询图片生成任务结果（即梦异步任务轮询）' })
    async queryImageTask(@Param('taskId') taskId: string) {
        return this.generationService.queryImageTask(taskId);
    }

    // ==================== 视频生成（同步） ====================

    @Post('video')
    @ApiOperation({ summary: 'AI视频生成（文生视频/图生视频）' })
    async generateVideo(
        @Body() dto: GenerateVideoDto,
        @CurrentUser() user: { id: string },
    ) {
        return this.generationService.generateVideo(dto, user.id);
    }

    @Get('video/task/:taskId')
    @ApiOperation({ summary: '查询视频生成任务结果（可灵异步任务轮询）' })
    async queryVideoTask(@Param('taskId') taskId: string) {
        return this.generationService.queryVideoTask(taskId);
    }

    // ==================== 混剪 / 爆款分析 ====================

    @Post('mixcut')
    @ApiOperation({ summary: '视频混剪任务（FFmpeg异步拼接）' })
    async mixcut(
        @Body() dto: MixcutDto,
        @CurrentUser() user: { id: string },
    ) {
        return this.generationService.mixcut(dto, user.id);
    }

    @Post('viral-analyze')
    @ApiOperation({ summary: '爆款结构分析（DeepSeek解析内容爆款元素）' })
    async viralAnalyze(
        @Body() dto: ViralAnalyzeDto,
        @CurrentUser() user: { id: string },
    ) {
        return this.generationService.viralAnalyze(dto, user.id);
    }

    // ==================== 历史记录 ====================

    @Get('history')
    @ApiOperation({ summary: '查询生成历史（分页+过滤）' })
    @ApiQuery({ name: 'page', required: false, type: Number })
    @ApiQuery({ name: 'pageSize', required: false, type: Number })
    @ApiQuery({ name: 'provider', required: false, type: String })
    @ApiQuery({ name: 'resultType', required: false, type: String })
    @ApiQuery({ name: 'status', required: false, type: String })
    async getHistory(
        @Query() query: HistoryQueryDto,
        @CurrentUser() user: { id: string },
    ) {
        return this.historyService.findAll(user.id, query);
    }

    @Get('history/:id')
    @ApiOperation({ summary: '生成历史详情' })
    async getHistoryById(
        @Param('id') id: string,
        @CurrentUser() user: { id: string },
    ) {
        return this.historyService.findOne(id, user.id);
    }

    @Delete('history/:id')
    @ApiOperation({ summary: '删除生成历史（软删除到回收站）' })
    async deleteHistory(
        @Param('id') id: string,
        @CurrentUser() user: { id: string },
    ) {
        await this.historyService.remove(id, user.id);
        return { success: true };
    }

    // ==================== 余额查询 ====================

    @Get('balance')
    @ApiOperation({ summary: '查询所有Provider的API余额（数据库当前记录）' })
    async listBalances(@CurrentUser() user: { id: string }) {
        return this.balanceService.listBalances(user.id);
    }

    @Post('balance/sync')
    @ApiOperation({ summary: '同步所有Provider的API余额（实时查询并入库）' })
    async syncBalances(@CurrentUser() user: { id: string }) {
        const results = await this.balanceService.syncAllBalances(user.id);
        return { items: results };
    }

    @Get('balance/:provider')
    @ApiOperation({ summary: '查询单个Provider余额（实时查询并入库）' })
    async getProviderBalance(
        @Param('provider') provider: string,
        @CurrentUser() user: { id: string },
    ) {
        if (!provider) {
            throw new NotFoundException('provider 参数必填');
        }
        return this.balanceService.getBalance(provider, user.id);
    }
}
