import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LLMRouterService } from '../../ai/services/llm-router.service';
import { SessionEntity } from '../entities/session.entity';
import { MessageEntity } from '../entities/message.entity';
import { MessageAggregationService } from './message-aggregation.service';
import { SensitiveWordFilterService } from './sensitive-word-filter.service';

/**
 * AI 自动回复与人工接管子服务
 *
 * 设计意图：
 *   1. AI 自动回复：根据会话历史上下文调用 LLM 生成回复
 *   2. 人工接管：切换会话状态为 agent，新消息由人工处理
 *   3. 释放回 AI：切换会话状态为 active，AI 恢复自动回复
 *   4. 状态查询：返回当前会话的 AI/人工处理状态
 *
 *   状态机：
 *     active (AI 处理中)
 *       ↓ 客服点击接管
 *     waiting (等待接管，过渡态)
 *       ↓ 客服确认接管
 *     agent (人工处理中)
 *       ↓ 客服点击释放
 *     active (AI 恢复处理)
 *
 *   closed 状态为终态，需通过显式重新激活。
 *
 * 信息时效：截至 2026-07-15
 */
@Injectable()
export class AiReplyAndTakeoverService {
    private readonly logger = new Logger(AiReplyAndTakeoverService.name);

    /** 拼接历史上下文的最大消息条数 */
    private static readonly MAX_HISTORY_MESSAGES = 10;
    /** AI 回复内容最大长度 */
    private static readonly MAX_REPLY_LENGTH = 500;

    constructor(
        @InjectRepository(SessionEntity)
        private readonly sessionRepo: Repository<SessionEntity>,
        @InjectRepository(MessageEntity)
        private readonly messageRepo: Repository<MessageEntity>,
        private readonly llmRouter: LLMRouterService,
        private readonly aggregation: MessageAggregationService,
        private readonly sensitiveFilter: SensitiveWordFilterService,
    ) { }

    /**
     * 生成 AI 回复
     * 设计意图：
     *   1. 拉取会话最近 N 条消息作为上下文
     *   2. 调用 LLMRouterService 生成回复
     *   3. 对回复进行敏感词过滤，命中则替换为安全提示
     *   4. 返回回复内容（不直接发送，由调用方决定是否持久化）
     */
    async generateAiReply(sessionId: string): Promise<{ reply: string; session: SessionEntity }> {
        const session = await this.getSessionOrThrow(sessionId);

        // 仅在 active 状态下生成 AI 回复（人工接管中不自动回复）
        if (session.status === 'agent') {
            throw new Error(`会话 ${sessionId} 当前为人工接管中，无法生成 AI 回复`);
        }

        const history = await this.getRecentMessages(sessionId, AiReplyAndTakeoverService.MAX_HISTORY_MESSAGES);
        const prompt = this.buildReplyPrompt(session, history);

        const { content } = await this.llmRouter.chat(prompt, {
            tier: 'flash',
            maxTokens: 512,
            temperature: 0.6,
        });

        let reply = this.sanitizeReply(content);

        // 敏感词过滤：命中则替换为 ***，命中次数过多则降级为安全提示
        // P1 fail-closed 配套（2026-08）：filter 内部异常现在会抛出，
        // 此处 catch 后拒绝发送原始内容并告警（降级为转人工话术），
        // 绝不把未经校验的 AI 原文发给客户。
        try {
            const filterResult = this.sensitiveFilter.filter(reply);
            if (filterResult.hasSensitive) {
                this.logger.warn(
                    `AI 回复命中敏感词：会话${sessionId}, 命中${filterResult.hitCount}次, 词=${filterResult.hitWords.join(',')}`,
                );
                if (filterResult.hitCount >= 3) {
                    // 命中过多敏感词，说明 AI 回复严重偏离安全边界，降级为转人工
                    reply = '抱歉，我暂时无法回答这个问题，已为您转接人工客服，请稍候。';
                } else {
                    reply = filterResult.filtered;
                }
            }
        } catch (err) {
            this.logger.error(
                `敏感词过滤服务异常，拒绝发送 AI 原文并降级转人工: 会话${sessionId}, err=${(err as Error).message}`,
                (err as Error).stack,
            );
            reply = '抱歉，系统繁忙，已为您转接人工客服，请稍候。';
        }

        this.logger.log(
            `AI 回复已生成: 会话${sessionId}, 历史${history.length}条`,
        );
        return { reply, session };
    }

    /**
     * 发送 AI 回复（持久化为出站消息）
     */
    async sendAiReply(sessionId: string, reply?: string): Promise<MessageEntity> {
        const session = await this.getSessionOrThrow(sessionId);
        if (session.status === 'agent') {
            throw new Error(`会话 ${sessionId} 当前为人工接管中，无法发送 AI 回复`);
        }

        const finalReply = reply ?? (await this.generateAiReply(sessionId)).reply;

        return this.aggregation.persistOutboundMessage({
            sessionId,
            platform: session.platform,
            sourceUserId: session.sourceUserId,
            sourceUserName: session.sourceUserName,
            content: finalReply,
            messageType: 'text',
            aiReply: true,
            agentHandled: false,
            handledBy: null,
        });
    }

    /**
     * 人工接管会话
     * 设计意图：
     *   - 切换状态为 agent
     *   - 记录接管人 ID
     *   - 后续入站消息不触发 AI 自动回复
     */
    async takeoverByAgent(sessionId: string, agentId: string): Promise<SessionEntity> {
        const session = await this.getSessionOrThrow(sessionId);
        session.status = 'agent';
        session.assignedAgent = agentId;
        session.unreadCount = 0;
        const saved = await this.sessionRepo.save(session);
        this.logger.log(
            `会话 ${sessionId} 已被客服 ${agentId} 接管`,
        );
        return saved;
    }

    /**
     * 释放会话回 AI 处理
     */
    async releaseToAi(sessionId: string): Promise<SessionEntity> {
        const session = await this.getSessionOrThrow(sessionId);
        if (session.status !== 'agent') {
            this.logger.warn(
                `会话 ${sessionId} 当前状态为 ${session.status}，无需释放`,
            );
        }
        session.status = 'active';
        session.assignedAgent = null;
        const saved = await this.sessionRepo.save(session);
        this.logger.log(`会话 ${sessionId} 已释放回 AI 处理`);
        return saved;
    }

    /**
     * 获取会话状态（AI/人工处理中/等待接管）
     */
    async getSessionStatus(sessionId: string): Promise<{
        sessionId: string;
        status: SessionEntity['status'];
        assignedAgent: string | null;
        unreadCount: number;
        lastMessageAt: Date | null;
        description: string;
    }> {
        const session = await this.getSessionOrThrow(sessionId);
        const descriptionMap: Record<SessionEntity['status'], string> = {
            active: 'AI 自动回复中',
            waiting: '等待人工接管',
            agent: '人工接管中',
            closed: '已关闭',
        };
        return {
            sessionId: session.id,
            status: session.status,
            assignedAgent: session.assignedAgent,
            unreadCount: session.unreadCount,
            lastMessageAt: session.lastMessageAt,
            description: descriptionMap[session.status],
        };
    }

    /**
     * 关闭会话
     */
    async closeSession(sessionId: string): Promise<SessionEntity> {
        const session = await this.getSessionOrThrow(sessionId);
        session.status = 'closed';
        session.assignedAgent = null;
        const saved = await this.sessionRepo.save(session);
        this.logger.log(`会话 ${sessionId} 已关闭`);
        return saved;
    }

    /**
     * 拉取会话最近 N 条消息（按时间正序，便于拼装对话上下文）
     */
    private async getRecentMessages(
        sessionId: string,
        limit: number,
    ): Promise<MessageEntity[]> {
        const messages = await this.messageRepo.find({
            where: { sessionId },
            order: { createdAt: 'DESC' },
            take: limit,
        });
        return messages.reverse();
    }

    /**
     * 构建 LLM 提示词
     * 设计意图：
     *   1. 注入平台上下文
     *   2. 注入历史对话（最近 N 条）
     *   3. 明确回复要求：自然、简洁、不暴露 AI 身份
     */
    private buildReplyPrompt(session: SessionEntity, history: MessageEntity[]): string {
        const platformLabel = session.platform;
        const historyText = history
            .map((m) => {
                const role = m.direction === 'inbound' ? '客户' : (m.aiReply ? 'AI客服' : '人工客服');
                return `${role}: ${m.content}`;
            })
            .join('\n');

        return [
            '你是一个专业、友好的智能客服。请根据以下对话历史，生成一条拟人化的回复。',
            '',
            `【平台】${platformLabel}`,
            '【客户信息】',
            `来源用户ID：${session.sourceUserId}`,
            session.sourceUserName ? `昵称：${session.sourceUserName}` : '',
            '',
            '【对话历史】',
            historyText || '（无历史，新会话首条消息）',
            '',
            '【回复要求】',
            '1. 语气自然，像真人客服一样',
            '2. 回答简洁有用，不超过 200 字',
            '3. 如果无法解决问题，建议转人工客服',
            '4. 不要暴露你是 AI 的身份',
            '5. 只输出回复内容，不要其他格式或前缀',
        ].filter(Boolean).join('\n');
    }

    /**
     * 清理 LLM 返回内容（去除多余空白、限制长度）
     */
    private sanitizeReply(content: string): string {
        const trimmed = content.trim();
        if (trimmed.length <= AiReplyAndTakeoverService.MAX_REPLY_LENGTH) {
            return trimmed;
        }
        return trimmed.slice(0, AiReplyAndTakeoverService.MAX_REPLY_LENGTH - 3) + '...';
    }

    private async getSessionOrThrow(sessionId: string): Promise<SessionEntity> {
        const session = await this.sessionRepo.findOne({ where: { id: sessionId } });
        if (!session) throw new NotFoundException(`会话不存在: ${sessionId}`);
        return session;
    }
}
