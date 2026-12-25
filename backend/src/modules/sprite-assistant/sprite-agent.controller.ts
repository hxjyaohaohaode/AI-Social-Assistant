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
    BadRequestException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { Observable, from } from 'rxjs';
import { map } from 'rxjs/operators';
import { AgentOrchestratorService, OrchestratorInput } from './engine/agent-orchestrator.service';
import { ConversationStateService } from './engine/conversation-state.service';
import { ToolRegistryService } from './tools/tool-registry.service';
import { SpriteAssistantConfigService } from './services/sprite-assistant-config.service';
import { TrustLevel } from './enums/trust-level.enum';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';

/**
 * Agent 控制器（v2 - 真Agent 编排引擎）
 *
 * 设计意图：
 * - 独立于现有 SpriteAssistantController，避免单文件超 300 行
 * - 暴露 Agent 编排引擎 + 工具系统 + 对话状态管理能力
 * - 所有端点统一前缀 /sprite-assistant/agent
 *
 * 端点清单（用户任务要求）：
 * - POST   /chat               SSE 流式对话（基于 AgentOrchestratorService.runStream）
 * - POST   /chat/multi-modal   多模态输入（带附件）
 * - GET    /conversations      列出用户所有会话
 * - GET    /conversations/:id  获取某会话全部消息
 * - DELETE /conversations/:id  删除整个会话
 * - GET    /tools              列出所有注册工具
 * - POST   /feedback           提交反馈（自动学习偏好）
 * - GET    /memory             获取用户长期记忆
 * - DELETE /memory/:id         删除某条长期记忆
 *
 * 信息时效：截至 2026-07-18
 */
@ApiTags('智能助手-Agent')
@ApiBearerAuth()
@RequirePermissions('data:own_accounts')
@Controller('sprite-assistant/agent')
export class SpriteAgentController {
    private readonly logger = new Logger(SpriteAgentController.name);

    constructor(
        private readonly orchestrator: AgentOrchestratorService,
        private readonly conversation: ConversationStateService,
        private readonly registry: ToolRegistryService,
        private readonly assistantConfig: SpriteAssistantConfigService,
    ) { }

    /**
     * 服务端推导信任等级（2026-08-22 越权修复）。
     *
     * 此前 trustLevel 直接取自请求体，客户端传 'full' 即可让所有非 high
     * 风险工具免确认自动执行。现在完全忽略客户端值，从该用户持久化的
     * 助手配置（SpriteAssistantConfigService）推导，杜绝提权。
     */
    private async resolveTrustLevel(userId: string): Promise<'full' | 'partial' | 'confirm'> {
        try {
            const config = await this.assistantConfig.getConfig(userId);
            switch (config.trustLevel) {
                case TrustLevel.FULL_TRUST:
                    return 'full';
                case TrustLevel.CONFIRM_EACH:
                    return 'confirm';
                case TrustLevel.PARTIAL_TRUST:
                default:
                    return 'partial';
            }
        } catch {
            // 配置读取失败时按最保守档位（每次确认）处理：fail-closed
            return 'confirm';
        }
    }

    // ==================== 对话（SSE 流式）====================

    @Sse('chat')
    @ApiOperation({ summary: 'Agent 对话（SSE 流式，含工具调用与状态机事件）' })
    async chat(
        @Body() body: {
            message: string;
            sessionId?: string;
            currentPage?: string;
            userRole?: string;
        },
        @CurrentUser() user: { id: string },
    ): Promise<Observable<MessageEvent>> {
        if (!body?.message) {
            throw new BadRequestException('message 必填');
        }
        const sessionId = body.sessionId || `sess-${Date.now()}`;
        const input: OrchestratorInput = {
            userId: user.id,
            sessionId,
            message: body.message,
            currentPage: body.currentPage,
            // 2026-08-22 越权修复：trustLevel 由服务端持久化配置推导，禁止客户端指定
            trustLevel: await this.resolveTrustLevel(user.id),
            userRole: body.userRole,
            stream: true,
        };
        // 先持久化用户消息（异步非阻塞）
        this.conversation.appendMessage({
            userId: user.id, sessionId, role: 'user',
            message: body.message,
        }).catch((err) => this.logger.warn(`持久化用户消息失败: ${err.message}`));

        return from(this.orchestrator.runStream(input)).pipe(
            map((evt) => ({ data: evt } as MessageEvent)),
        );
    }

    // ==================== 多模态输入 ====================

    @Post('chat/multi-modal')
    @ApiOperation({ summary: '多模态输入（图片粘贴/文件上传）' })
    async multiModal(
        @Body() body: {
            message: string;
            attachments?: Record<string, unknown>;
            sessionId?: string;
            currentPage?: string;
        },
        @CurrentUser() user: { id: string },
    ) {
        if (!body?.message && !body?.attachments) {
            throw new BadRequestException('message 或 attachments 至少一个必填');
        }
        const sessionId = body.sessionId || `sess-${Date.now()}`;
        const input: OrchestratorInput = {
            userId: user.id,
            sessionId,
            message: body.message || '[多模态输入]',
            attachments: body.attachments,
            currentPage: body.currentPage,
            // 2026-08-22 越权修复：服务端推导信任等级
            trustLevel: await this.resolveTrustLevel(user.id),
            stream: false,
        };
        const output = await this.orchestrator.run(input);
        // 持久化用户消息和助手回复
        await this.conversation.appendMessage({
            userId: user.id, sessionId, role: 'user',
            message: body.message || '[多模态输入]', attachments: body.attachments,
        }).catch(() => undefined);
        await this.conversation.appendMessage({
            userId: user.id, sessionId, role: 'assistant',
            message: output.reply, intent: output.intent,
        }).catch(() => undefined);
        return output;
    }

    // ==================== 会话管理 ====================

    @Get('conversations')
    @ApiOperation({ summary: '列出用户所有会话' })
    async listConversations(
        @CurrentUser() user: { id: string },
        @Query('page') page?: string,
        @Query('pageSize') pageSize?: string,
    ) {
        return this.conversation.listSessions(
            user.id,
            page ? parseInt(page, 10) : 1,
            pageSize ? parseInt(pageSize, 10) : 20,
        );
    }

    @Get('conversations/:id')
    @ApiOperation({ summary: '获取某会话的全部消息（仅本人会话）' })
    async getConversation(
        @Param('id') sessionId: string,
        @CurrentUser() user: { id: string },
        @Query('limit') limit?: string,
    ) {
        // 2026-08-23 IDOR 修复：复合 userId 过滤，非本人会话返回空而非他人消息
        const messages = await this.conversation.getSessionMessages(
            user.id,
            sessionId,
            limit ? parseInt(limit, 10) : 100,
        );
        return { sessionId, messages, count: messages.length };
    }

    @Delete('conversations/:id')
    @ApiOperation({ summary: '删除整个会话（物理删除消息记录）' })
    async deleteConversation(
        @Param('id') sessionId: string,
        @CurrentUser() user: { id: string },
    ) {
        return this.conversation.deleteSession(user.id, sessionId);
    }

    // ==================== 工具系统 ====================

    @Get('tools')
    @ApiOperation({ summary: '列出所有已注册工具（按类别）' })
    async listTools(@Query('category') category?: string) {
        if (category) {
            return {
                category,
                tools: this.registry.listByCategory(category as never),
            };
        }
        return {
            tools: this.registry.listAll(),
            total: this.registry.listAll().length,
        };
    }

    // ==================== 反馈与偏好学习 ====================

    @Post('feedback')
    @ApiOperation({ summary: '提交反馈（自动学习用户偏好写入 mem0）' })
    async feedback(
        @Body() body: { messageId: string; feedback: 'like' | 'dislike'; comment?: string },
        @CurrentUser() user: { id: string },
    ) {
        if (!body?.messageId || !body?.feedback) {
            throw new BadRequestException('messageId 和 feedback 必填');
        }
        return this.conversation.submitFeedback({
            messageId: body.messageId,
            userId: user.id,
            feedback: body.feedback,
            comment: body.comment,
        });
    }

    // ==================== 长期记忆 ====================

    @Get('memory')
    @ApiOperation({ summary: '获取用户长期记忆列表' })
    async listMemory(
        @CurrentUser() user: { id: string },
        @Query('limit') limit?: string,
    ) {
        return {
            memories: await this.conversation.getMemories(
                user.id,
                limit ? parseInt(limit, 10) : 50,
            ),
        };
    }

    @Delete('memory/:id')
    @ApiOperation({ summary: '删除某条长期记忆（让助手忘记）' })
    async forgetMemory(
        @Param('id') memoryId: string,
        @CurrentUser() user: { id: string },
    ) {
        const ok = await this.conversation.forgetMemory(user.id, memoryId);
        return { ok, memoryId };
    }

    // ==================== 历史回溯 ====================

    @Get('history/search')
    @ApiOperation({ summary: '历史回溯查询："上周三我问了你什么"' })
    async historySearch(
        @CurrentUser() user: { id: string },
        @Query('keyword') keyword?: string,
        @Query('startDate') startDate?: string,
        @Query('endDate') endDate?: string,
        @Query('limit') limit?: string,
    ) {
        return this.conversation.historySearch(user.id, {
            keyword,
            startDate: startDate ? new Date(startDate) : undefined,
            endDate: endDate ? new Date(endDate) : undefined,
            limit: limit ? parseInt(limit, 10) : 20,
        });
    }
}
