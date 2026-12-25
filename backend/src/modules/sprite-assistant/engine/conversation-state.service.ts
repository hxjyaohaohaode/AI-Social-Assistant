import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import { SpriteHistoryEntity } from '../entities/sprite-history.entity';
import { Mem0Service } from '../services/mem0.service';

/**
 * 对话状态管理服务
 *
 * 设计意图（三层记忆架构）：
 * - 短期记忆：当前会话的消息历史（SpriteHistoryEntity，按 sessionId 查询）
 * - 长期记忆：跨会话的用户偏好/历史决策（Mem0Service）
 * - 用户偏好学习：从历史反馈中提炼偏好（like/dislike 强化学习）
 *
 * 核心能力：
 * - 开启/获取/关闭会话
 * - 追加消息（含意图标签、实体抽取结果）
 * - 检索相关记忆（短期 + 长期合并）
 * - 提交反馈（like/dislike）→ 自动学习用户偏好写入 mem0
 * - 列出用户所有会话（用于"上次我们聊了什么"）
 *
 * 信息时效：截至 2026-07-18
 */
@Injectable()
export class ConversationStateService {
    private readonly logger = new Logger(ConversationStateService.name);

    constructor(
        @InjectRepository(SpriteHistoryEntity)
        private readonly historyRepo: Repository<SpriteHistoryEntity>,
        @Optional() private readonly mem0?: Mem0Service,
    ) { }

    /** 开启新会话，返回 sessionId */
    async startSession(userId: string): Promise<string> {
        const sessionId = `sess-${uuidv4()}`;
        // 写入系统消息标记会话开始
        const entity = this.historyRepo.create({
            userId,
            sessionId,
            role: 'system',
            message: '[session_started]',
            intent: 'session_start',
        });
        await this.historyRepo.save(entity);
        this.logger.log(`开启会话: userId=${userId} sessionId=${sessionId}`);
        return sessionId;
    }

    /** 追加一条消息到当前会话 */
    async appendMessage(params: {
        userId: string;
        sessionId: string;
        role: 'user' | 'assistant' | 'system';
        message: string;
        intent?: string;
        entities?: Record<string, unknown>;
        attachments?: Record<string, unknown>;
        tokensUsed?: number;
        responseTimeMs?: number;
    }): Promise<SpriteHistoryEntity> {
        const entity = this.historyRepo.create({
            userId: params.userId,
            sessionId: params.sessionId,
            role: params.role,
            message: params.message,
            intent: params.intent,
            entities: params.entities,
            attachments: params.attachments,
            tokensUsed: params.tokensUsed ?? 0,
            responseTimeMs: params.responseTimeMs,
        });
        return this.historyRepo.save(entity);
    }

    /**
     * 获取会话的全部消息（按时间正序）
     * 2026-08-23 IDOR 修复：复合 {userId, sessionId} 查询，防止凭 sessionId 裸查他人会话。
     */
    async getSessionMessages(userId: string, sessionId: string, limit = 100): Promise<SpriteHistoryEntity[]> {
        return this.historyRepo.find({
            where: { userId, sessionId },
            order: { createdAt: 'ASC' },
            take: limit,
        });
    }

    /** 列出用户所有会话（按最后活跃时间倒序） */
    async listSessions(userId: string, page = 1, pageSize = 20): Promise<{
        items: Array<{ sessionId: string; lastMessage: string; lastActiveAt: Date; messageCount: number; intentSummary: string }>;
        total: number;
    }> {
        const [all, total] = await this.historyRepo.findAndCount({
            where: { userId },
            order: { createdAt: 'DESC' },
            take: 500, // 最近500条消息中聚合会话
        });
        const sessionMap = new Map<string, { lastMessage: string; lastActiveAt: Date; messageCount: number; intents: string[] }>();
        for (const msg of all) {
            if (!msg.sessionId) continue;
            const existing = sessionMap.get(msg.sessionId);
            if (!existing) {
                sessionMap.set(msg.sessionId, {
                    lastMessage: msg.message,
                    lastActiveAt: msg.createdAt,
                    messageCount: 1,
                    intents: msg.intent ? [msg.intent] : [],
                });
            } else {
                existing.messageCount += 1;
                if (msg.createdAt > existing.lastActiveAt) {
                    existing.lastActiveAt = msg.createdAt;
                    existing.lastMessage = msg.message;
                }
                if (msg.intent && !existing.intents.includes(msg.intent)) {
                    existing.intents.push(msg.intent);
                }
            }
        }
        const items = Array.from(sessionMap.entries())
            .map(([sessionId, info]) => ({
                sessionId,
                lastMessage: info.lastMessage.slice(0, 100),
                lastActiveAt: info.lastActiveAt,
                messageCount: info.messageCount,
                intentSummary: info.intents.slice(0, 5).join(', '),
            }))
            .sort((a, b) => b.lastActiveAt.getTime() - a.lastActiveAt.getTime())
            .slice((page - 1) * pageSize, page * pageSize);
        return { items, total: sessionMap.size };
    }

    /** 删除整个会话（物理删除消息记录） */
    async deleteSession(userId: string, sessionId: string): Promise<{ deleted: number }> {
        const result = await this.historyRepo.delete({ userId, sessionId });
        return { deleted: result.affected || 0 };
    }

    /**
     * 检索相关上下文（短期 + 长期合并）
     * 设计意图：每次 Agent 决策前调用，提供完整的对话背景
     */
    async retrieveContext(userId: string, sessionId: string, query: string): Promise<{
        shortTerm: SpriteHistoryEntity[];
        longTerm: Array<{ content: string; importance: number; memoryType: string }>;
    }> {
        const [shortTerm, longTermRaw] = await Promise.all([
            this.getSessionMessages(userId, sessionId, 20),
            this.mem0 ? this.mem0.search(userId, query, 5).catch(() => [] as Array<{ memory: import('../entities/sprite-memory.entity').SpriteMemoryEntity; score: number }>) : [],
        ]);
        // mem0.search 返回 { memory, score }[]，提取 memory 字段
        const longTerm = (longTermRaw || []).map((item) => {
            const m = item.memory;
            return {
                content: m.content,
                importance: m.importance,
                memoryType: m.memoryType,
            };
        });
        return { shortTerm, longTerm };
    }

    /**
     * 提交反馈并学习用户偏好
     * 设计意图：
     * - 记录 like/dislike 到 SpriteHistoryEntity.feedback
     * - 若 dislike，自动总结"用户不喜欢XX"写入 mem0（下次避免）
     * - 若 like，自动总结"用户喜欢XX"写入 mem0（下次复用）
     */
    async submitFeedback(params: {
        messageId: string;
        userId: string;
        feedback: 'like' | 'dislike';
        comment?: string;
    }): Promise<{ learned: boolean; memoryId?: string }> {
        const msg = await this.historyRepo.findOne({ where: { id: params.messageId, userId: params.userId } });
        if (!msg) return { learned: false };

        msg.feedback = params.feedback;
        // entity feedbackComment 字段为 string（非 nullable），无评论时置空字符串
        msg.feedbackComment = params.comment || '';
        await this.historyRepo.save(msg);

        // 学习偏好（写入 mem0）
        if (this.mem0) {
            try {
                const preference = this.extractPreference(msg.message, params.feedback, params.comment);
                const memory = await this.mem0.add(
                    params.userId,
                    preference,
                    {
                        type: 'preference',
                        feedback: params.feedback,
                        sourceMessageId: msg.id,
                        sessionId: msg.sessionId,
                    },
                    'preference',
                    params.feedback === 'like' ? 0.8 : 0.7,
                );
                this.logger.log(`用户偏好已学习: userId=${params.userId} feedback=${params.feedback}`);
                return { learned: true, memoryId: memory?.id };
            } catch (err) {
                this.logger.warn(`偏好学习失败: ${(err as Error).message}`);
                return { learned: false };
            }
        }
        return { learned: false };
    }

    /**
     * 从用户消息+反馈中提炼偏好描述
     * 简化版：直接组合消息片段+反馈标签（生产环境应调用 LLM 总结）
     */
    private extractPreference(message: string, feedback: 'like' | 'dislike', comment?: string): string {
        const action = feedback === 'like' ? '喜欢' : '不喜欢';
        const snippet = message.slice(0, 80);
        const commentPart = comment ? `（用户备注：${comment}）` : '';
        return `用户${action}这类回答：${snippet}${commentPart}`;
    }

    /**
     * 获取用户长期记忆列表
     * mem0.list 返回 { items, total }，此处仅返回 items 数组
     */
    async getMemories(userId: string, limit = 50): Promise<unknown[]> {
        if (!this.mem0) return [];
        try {
            const result = await this.mem0.list(userId, { limit });
            return result?.items || [];
        } catch {
            return [];
        }
    }

    /**
     * 删除某条长期记忆（2026-08-23 IDOR 修复：userId 复合条件）
     */
    async forgetMemory(userId: string, memoryId: string): Promise<boolean> {
        if (!this.mem0) return false;
        try {
            return await this.mem0.delete(userId, memoryId);
        } catch {
            return false;
        }
    }

    /**
     * 跨会话历史回溯查询："上周三我问了你什么"
     * 设计意图：按时间范围 + 用户ID 查询历史消息
     */
    async historySearch(userId: string, options: {
        startDate?: Date;
        endDate?: Date;
        keyword?: string;
        limit?: number;
    }): Promise<SpriteHistoryEntity[]> {
        const qb = this.historyRepo.createQueryBuilder('h')
            .where('h.user_id = :userId', { userId })
            .andWhere('h.role = :role', { role: 'user' });
        if (options.startDate) qb.andWhere('h.created_at >= :start', { start: options.startDate });
        if (options.endDate) qb.andWhere('h.created_at <= :end', { end: options.endDate });
        if (options.keyword) qb.andWhere('h.message LIKE :kw', { kw: `%${options.keyword}%` });
        qb.orderBy('h.created_at', 'DESC').limit(options.limit || 20);
        return qb.getMany();
    }
}
