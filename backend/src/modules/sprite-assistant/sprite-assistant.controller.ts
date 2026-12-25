import {
    Controller,
    Get,
    Post,
    Put,
    Delete,
    Param,
    Body,
    Query,
    Sse,
    MessageEvent,
    Logger,
    NotFoundException,
    HttpCode,
    HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ChatService, ChatRequest, ChatStreamEvent } from './services/chat.service';
import { Mem0Service } from './services/mem0.service';
import { LangGraphService, WorkflowDef } from './services/langgraph.service';
import { HermesService } from './services/hermes.service';
import { EvolutionService } from './services/evolution.service';
import { VideoReviewService, VideoMeta } from './services/video-review.service';
import { TrustService, TrustLevel, OperationCategory } from './services/trust.service';
import { CozeSearchService } from './services/coze-search.service';
import { SpriteScheduleEntity } from './entities/sprite-schedule.entity';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import {
    UpdateCozeConfigDto,
    CozePlatform,
} from './dto/coze-search.dto';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';

/**
 * 智能助手主控制器
 *
 * 端点设计：
 * - 对话（流式 SSE） / 反馈
 * - 记忆 CRUD
 * - 工作流状态 / 取消
 * - 历史回溯（自然语言）
 * - 进化状态
 * - 自动审片
 * - 智能提醒日程
 * - 信任等级配置
 *
 * 鉴权：全局 JwtAuthGuard 已在 AppModule 注册，user.id 通过 @CurrentUser 注入
 */
@ApiTags('智能助手')
@ApiBearerAuth()
@RequirePermissions('data:own_accounts')
@Controller('sprite-assistant')
export class SpriteAssistantController {
    private readonly logger = new Logger(SpriteAssistantController.name);

    constructor(
        private readonly chatService: ChatService,
        private readonly mem0Service: Mem0Service,
        private readonly langGraphService: LangGraphService,
        private readonly hermesService: HermesService,
        private readonly evolutionService: EvolutionService,
        private readonly videoReviewService: VideoReviewService,
        private readonly trustService: TrustService,
        private readonly cozeSearchService: CozeSearchService,
        @InjectRepository(SpriteScheduleEntity)
        private readonly scheduleRepo: Repository<SpriteScheduleEntity>,
    ) { }

    // ==================== 对话 ====================

    @Post('chat')
    @ApiOperation({ summary: '智能助手对话（非流式）' })
    async chat(@Body() body: ChatRequest, @CurrentUser() user: { id: string }) {
        return this.chatService.chat(user.id, body);
    }

    @Sse('chat/stream')
    @ApiOperation({ summary: '智能助手对话（SSE 流式）' })
    chatStream(
        @Query('message') message: string,
        @CurrentUser() user: { id: string },
        @Query('sessionId') sessionId?: string,
    ): Observable<MessageEvent> {
        if (!message) {
            return new Observable<MessageEvent>((sub) => {
                sub.next({
                    data: { type: 'error', payload: { message: 'message 必填' } } as ChatStreamEvent,
                });
                sub.complete();
            });
        }
        return this.chatService
            .chatStream(user.id, { message, sessionId, stream: true })
            .pipe(map((evt: ChatStreamEvent) => ({ data: evt } as MessageEvent)));
    }

    @Post('feedback')
    @ApiOperation({ summary: '用户反馈（点赞 / 点踩）' })
    async feedback(
        @Body() body: { historyId: string; feedback: 'like' | 'dislike'; comment?: string },
        @CurrentUser() user: { id: string },
    ) {
        await this.hermesService.recordFeedback(body.historyId, body.feedback, body.comment);
        // 反馈也触发进化评估（不阻塞返回）
        this.evolutionService
            .recordOutcome({
                input: `history:${body.historyId}`,
                output: body.feedback,
                feedback: body.feedback,
                hasError: false,
            })
            .catch((err) => this.logger.warn(`进化评估失败: ${err.message}`));
        return { ok: true };
    }

    // ==================== 记忆 ====================

    @Get('memories/search')
    @ApiOperation({ summary: '语义检索相关记忆（Task 25.1 mem0 扩展）' })
    async searchMemories(
        @CurrentUser() user: { id: string },
        @Query('query') query: string,
        @Query('limit') limit?: number,
    ) {
        const results = await this.mem0Service.search(user.id, query || '', limit || 5);
        return {
            items: results.map((r) => ({
                id: r.memory.id,
                content: r.memory.content,
                memoryType: r.memory.memoryType,
                importance: r.memory.importance,
                createdAt: r.memory.createdAt,
                lastAccessedAt: r.memory.lastAccessedAt,
                score: r.score,
            })),
            total: results.length,
        };
    }

    @Get('memories')
    @ApiOperation({ summary: '获取记忆列表' })
    async listMemories(
        @CurrentUser() user: { id: string },
        @Query('keyword') keyword?: string,
        @Query('memoryType') memoryType?: string,
        @Query('limit') limit?: number,
        @Query('offset') offset?: number,
    ) {
        return this.mem0Service.list(user.id, { keyword, memoryType, limit, offset });
    }

    @Post('memories')
    @ApiOperation({ summary: '添加记忆' })
    async addMemory(
        @Body() body: {
            content: string;
            memoryType?: 'preference' | 'decision' | 'summary' | 'fact' | 'general';
            metadata?: Record<string, unknown>;
            importance?: number;
        },
        @CurrentUser() user: { id: string },
    ) {
        return this.mem0Service.add(
            user.id,
            body.content,
            body.metadata || {},
            body.memoryType || 'general',
            body.importance,
        );
    }

    @Put('memories/:id')
    @ApiOperation({ summary: '更新记忆（仅本人记忆）' })
    async updateMemory(
        @Param('id') id: string,
        @Body() body: { content: string; metadata?: Record<string, unknown> },
        @CurrentUser() user: { id: string },
    ) {
        // 2026-08-23 IDOR 修复：复合 userId 归属校验，非 owner 统一 404（防存在性探测）
        const updated = await this.mem0Service.update(user.id, id, body.content, body.metadata);
        if (!updated) throw new NotFoundException(`记忆 ${id} 不存在`);
        return updated;
    }

    @Delete('memories/:id')
    @ApiOperation({ summary: '删除记忆（仅本人记忆）' })
    async deleteMemory(@Param('id') id: string, @CurrentUser() user: { id: string }) {
        const ok = await this.mem0Service.delete(user.id, id);
        if (!ok) throw new NotFoundException(`记忆 ${id} 不存在`);
        return { ok: true };
    }

    // ==================== 工作流 ====================

    /**
     * 以下三个 /workflow/:taskId 端点均先做归属校验（C-02 同型，Task 3.5 修复）：
     * 仅凭 taskId 即可读取/取消/驱动他人工作流的 IDOR 已闭合——
     * 以当前用户 id 复合校验任务归属，非 owner 或不存在统一 404（防存在性探测）。
     */
    @Get('workflow/:taskId')
    @ApiOperation({ summary: '获取工作流状态' })
    async getWorkflow(
        @Param('taskId') taskId: string,
        @CurrentUser() user: { id: string },
    ) {
        await this.langGraphService.assertTaskOwnership(taskId, user.id);
        const status = await this.langGraphService.getWorkflowStatus(taskId);
        if (!status) throw new NotFoundException(`工作流 ${taskId} 不存在`);
        return status;
    }

    @Post('workflow/:taskId/cancel')
    @ApiOperation({ summary: '取消工作流' })
    async cancelWorkflow(
        @Param('taskId') taskId: string,
        @CurrentUser() user: { id: string },
    ) {
        await this.langGraphService.assertTaskOwnership(taskId, user.id);
        await this.langGraphService.cancel(taskId);
        return { ok: true };
    }

    @Post('workflow/:taskId/run')
    @ApiOperation({ summary: '执行工作流（传入节点定义）' })
    async runWorkflow(
        @Param('taskId') taskId: string,
        @Body() body: { def: WorkflowDef },
        @CurrentUser() user: { id: string },
    ) {
        await this.langGraphService.assertTaskOwnership(taskId, user.id);
        return this.langGraphService.runAll(taskId, body.def);
    }

    // ==================== 历史回溯 ====================

    @Get('history')
    @ApiOperation({ summary: '历史回溯（支持自然语言查询）' })
    async getHistory(
        @CurrentUser() user: { id: string },
        @Query('query') query?: string,
        @Query('keyword') keyword?: string,
        @Query('intent') intent?: string,
        @Query('startDate') startDate?: string,
        @Query('endDate') endDate?: string,
        @Query('limit') limit?: number,
    ) {
        if (query) {
            // 自然语言查询模式（如"上周三我问了你什么"）
            return this.hermesService.naturalLanguageSearch(user.id, query);
        }
        return this.hermesService.search(user.id, {
            keyword,
            intent,
            startDate: startDate ? new Date(startDate) : undefined,
            endDate: endDate ? new Date(endDate) : undefined,
            limit,
        });
    }

    // ==================== 进化状态 ====================

    @Get('evolution')
    @ApiOperation({ summary: '获取进化状态' })
    async getEvolutionStatus() {
        return this.evolutionService.getStatus();
    }

    @Get('evolution/history')
    @ApiOperation({ summary: '获取进化历史' })
    async getEvolutionHistory(@Query('limit') limit?: number) {
        return this.evolutionService.getHistory(limit);
    }

    // ==================== 自动审片 ====================

    @Post('review/video')
    @ApiOperation({ summary: '自动视频审片' })
    async reviewVideo(@Body() body: { meta: VideoMeta; platform?: string }) {
        return this.videoReviewService.review(body.meta, body.platform);
    }

    // ==================== 智能提醒日程 ====================

    @Post('schedule')
    @ApiOperation({ summary: '智能提醒日程（助手抽取并写入）' })
    async createSchedule(
        @Body() body: {
            task: string;
            executeAt: string;
            sourceSession?: string;
            metadata?: Record<string, unknown>;
        },
        @CurrentUser() user: { id: string },
    ) {
        const entity = this.scheduleRepo.create({
            userId: user.id,
            task: body.task,
            executeAt: new Date(body.executeAt),
            sourceSession: body.sourceSession,
            metadata: body.metadata,
        });
        return this.scheduleRepo.save(entity);
    }

    @Get('schedule')
    @ApiOperation({ summary: '获取用户日程' })
    async listSchedules(
        @CurrentUser() user: { id: string },
        @Query('completed') completed?: string,
    ) {
        const where: Record<string, unknown> = { userId: user.id };
        if (completed !== undefined) where.completed = completed === 'true';
        return this.scheduleRepo.find({
            where,
            order: { executeAt: 'ASC' },
        });
    }

    // ==================== 信任等级 ====================

    @Get('trust-levels')
    @ApiOperation({ summary: '获取信任等级配置（仅本人）' })
    async getTrustLevels(@CurrentUser() user: { id: string }) {
        return this.trustService.getConfig(user.id);
    }

    @Put('trust-levels')
    @ApiOperation({ summary: '更新信任等级配置（仅影响本人，per-user 隔离）' })
    async updateTrustLevels(
        @Body() body: {
            levels?: Partial<Record<OperationCategory, TrustLevel>>;
            overrides?: Record<string, TrustLevel>;
        },
        @CurrentUser() user: { id: string },
    ) {
        return this.trustService.updateConfig(user.id, body);
    }

    // ==================== Coze 多平台搜索（迁移自原 coze 模块） ====================
    //
    // 路由设计：
    //   - POST /api/sprite-assistant/search/xiaohongshu  小红书搜索（必走 Coze）
    //   - POST /api/sprite-assistant/search/douyin        抖音搜索
    //   - POST /api/sprite-assistant/search/web-hotspot   网络热点搜索
    //   - POST /api/sprite-assistant/search/multi         多平台并行搜索
    //   - GET  /api/sprite-assistant/coze/config          获取配置（脱敏）
    //   - PUT  /api/sprite-assistant/coze/config          更新配置
    //   - POST /api/sprite-assistant/coze/test            连通性测试
    //
    // 迁移说明（2026-07-18）：
    //   - 接口实现与原 coze.controller.ts 完全一致，仅迁移路径前缀
    //   - 鉴权依赖全局 JwtAuthGuard（在 AppModule 注册），无需在控制器层重复 @UseGuards

    @Post('search/xiaohongshu')
    @ApiOperation({ summary: '小红书搜索（必走 Coze 工作流）' })
    @HttpCode(HttpStatus.OK)
    async searchXiaohongshu(
        @Body() body: { query: string; limit?: number },
    ) {
        const items = await this.cozeSearchService.searchXiaohongshu(
            body.query,
            body.limit ?? 20,
        );
        return { items, total: items.length, platform: 'xiaohongshu' };
    }

    @Post('search/douyin')
    @ApiOperation({ summary: '抖音搜索（走 Coze 工作流）' })
    @HttpCode(HttpStatus.OK)
    async searchDouyin(
        @Body() body: { query: string; limit?: number },
    ) {
        const items = await this.cozeSearchService.searchDouyin(
            body.query,
            body.limit ?? 20,
        );
        return { items, total: items.length, platform: 'douyin' };
    }

    @Post('search/web-hotspot')
    @ApiOperation({ summary: '网络热点搜索（走 Coze 工作流）' })
    @HttpCode(HttpStatus.OK)
    async searchWebHotspot(
        @Body() body: { query: string; limit?: number },
    ) {
        const items = await this.cozeSearchService.searchWebHotspot(
            body.query,
            body.limit ?? 20,
        );
        return { items, total: items.length, platform: 'web' };
    }

    @Post('search/multi')
    @ApiOperation({ summary: '多平台并行搜索 + 结果分组' })
    @HttpCode(HttpStatus.OK)
    async multiPlatformSearch(
        @Body() body: { query: string; platforms: CozePlatform[]; limit?: number },
    ) {
        return this.cozeSearchService.multiPlatformSearch(
            body.query,
            body.platforms,
            body.limit ?? 20,
        );
    }

    // -------------------- Coze 配置 --------------------

    @Get('coze/config')
    @ApiOperation({ summary: '获取 Coze 配置（脱敏）' })
    async getCozeConfig() {
        return this.cozeSearchService.getConfigForClient();
    }

    @Put('coze/config')
    @ApiOperation({ summary: '更新 Coze 配置' })
    async updateCozeConfig(@Body() dto: UpdateCozeConfigDto) {
        return this.cozeSearchService.updateConfig(dto);
    }

    // -------------------- Coze 连通性测试 --------------------

    @Post('coze/test')
    @ApiOperation({ summary: '测试 Coze 连通性' })
    @HttpCode(HttpStatus.OK)
    async testCozeConnection() {
        return this.cozeSearchService.testConnection();
    }
}
