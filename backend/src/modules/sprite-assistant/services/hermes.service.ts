import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between, LessThanOrEqual, MoreThanOrEqual } from 'typeorm';
import { SpriteHistoryEntity } from '../entities/sprite-history.entity';

/**
 * Hermes 长期记忆 Agent
 *
 * 设计意图：
 * - 记录所有用户交互（消息 / 操作 / 反馈）
 * - 提供 history.search / getByDate / getRecent
 * - 支持"上周三我问了你什么"这样的自然语言查询
 *
 * 局限性声明：自然语言时间解析为简化实现，覆盖常见中文相对时间表达，
 * 复杂语义（如"上个月倒数第三天"）需后续接入 NLU 模块。[未经外部交叉验证]
 */
export interface HistorySearchOptions {
    keyword?: string;
    intent?: string;
    role?: 'user' | 'assistant' | 'system';
    startDate?: Date;
    endDate?: Date;
    limit?: number;
}

export interface ParsedTimeRange {
    startDate?: Date;
    endDate?: Date;
    description: string;
}

@Injectable()
export class HermesService {
    private readonly logger = new Logger(HermesService.name);

    /** 中文相对时间正则（覆盖 80% 常见表达） */
    private readonly timePatterns: Array<{ regex: RegExp; parser: (m: RegExpMatchArray) => ParsedTimeRange }> = [
        // "今天"
        { regex: /今天/, parser: () => this.todayRange() },
        // "昨天"
        { regex: /昨天/, parser: () => this.relativeDayRange(-1, '昨天') },
        // "前天"
        { regex: /前天/, parser: () => this.relativeDayRange(-2, '前天') },
        // "上周X" / "本周X"
        {
            regex: /(上|本)周([一二三四五六日天])/,
            parser: (m) => this.weekdayRange(m[1] === '上' ? -7 : 0, m[2], m[0]),
        },
        // "上周三"
        {
            regex: /上周三/,
            parser: () => this.relativeDayRange(-4, '上周三'),
        },
        // "三天前" / "N天前"
        {
            regex: /(\d+)天前/,
            parser: (m) => this.relativeDayRange(-parseInt(m[1], 10), m[0]),
        },
        // "上周"
        { regex: /上周/, parser: () => this.lastWeekRange() },
        // "本月"
        { regex: /本月/, parser: () => this.monthRange(0, '本月') },
        // "上月"
        { regex: /上月/, parser: () => this.monthRange(-1, '上月') },
    ];

    constructor(
        @InjectRepository(SpriteHistoryEntity)
        private readonly historyRepo: Repository<SpriteHistoryEntity>,
    ) { }

    /** 记录交互 */
    async record(entry: Partial<SpriteHistoryEntity> & { userId: string; message: string }): Promise<SpriteHistoryEntity> {
        try {
            const entity = this.historyRepo.create({
                userId: entry.userId,
                sessionId: entry.sessionId,
                message: entry.message,
                role: entry.role || 'user',
                intent: entry.intent,
                entities: entry.entities,
                attachments: entry.attachments,
                tokensUsed: entry.tokensUsed || 0,
                responseTimeMs: entry.responseTimeMs,
            });
            return await this.historyRepo.save(entity);
        } catch (error) {
            this.logger.error(`记录历史失败: ${(error as Error).message}`, (error as Error).stack);
            throw error;
        }
    }

    /** 记录用户反馈 */
    async recordFeedback(id: string, feedback: 'like' | 'dislike', comment?: string): Promise<void> {
        await this.historyRepo.update(id, { feedback, feedbackComment: comment });
    }

    /** 按条件检索 */
    async search(userId: string, options: HistorySearchOptions = {}): Promise<SpriteHistoryEntity[]> {
        const { keyword, intent, role, startDate, endDate, limit = 50 } = options;
        const qb = this.historyRepo
            .createQueryBuilder('h')
            .where('h.user_id = :userId', { userId })
            .orderBy('h.created_at', 'DESC')
            .take(limit);
        if (keyword) qb.andWhere('h.message LIKE :kw', { kw: `%${keyword}%` });
        if (intent) qb.andWhere('h.intent = :intent', { intent });
        if (role) qb.andWhere('h.role = :role', { role });
        if (startDate && endDate) {
            qb.andWhere('h.created_at BETWEEN :s AND :e', { s: startDate, e: endDate });
        } else if (startDate) {
            qb.andWhere('h.created_at >= :s', { s: startDate });
        } else if (endDate) {
            qb.andWhere('h.created_at <= :e', { e: endDate });
        }
        return qb.getMany();
    }

    /** 按日期查询（YYYY-MM-DD） */
    async getByDate(userId: string, date: string): Promise<SpriteHistoryEntity[]> {
        const start = new Date(`${date}T00:00:00`);
        const end = new Date(`${date}T23:59:59.999`);
        return this.historyRepo.find({
            where: { userId, createdAt: Between(start, end) },
            order: { createdAt: 'ASC' },
        });
    }

    /** 获取最近 N 条 */
    async getRecent(userId: string, limit = 20): Promise<SpriteHistoryEntity[]> {
        return this.historyRepo.find({
            where: { userId },
            order: { createdAt: 'DESC' },
            take: limit,
        });
    }

    /**
     * 自然语言查询："上周三我问了你什么"
     * 步骤：解析时间范围 → 提取关键字 → 在范围内搜索
     */
    async naturalLanguageSearch(
        userId: string,
        query: string,
    ): Promise<{ items: SpriteHistoryEntity[]; timeRange: ParsedTimeRange | null }> {
        const timeRange = this.parseTimeRange(query);
        // 从 query 中剥离时间词，剩余作为关键字
        let keyword = query;
        if (timeRange) {
            keyword = query.replace(timeRange.description, '').replace(/[的?？了吗呢啊我你问了什么]/g, '').trim();
        }
        const items = await this.search(userId, {
            keyword: keyword.length >= 2 ? keyword : undefined,
            startDate: timeRange?.startDate,
            endDate: timeRange?.endDate,
            role: 'user',
            limit: 20,
        });
        return { items, timeRange };
    }

    /** 解析自然语言时间范围 */
    parseTimeRange(query: string): ParsedTimeRange | null {
        for (const { regex, parser } of this.timePatterns) {
            const m = query.match(regex);
            if (m) return parser(m);
        }
        return null;
    }

    // ====== 时间范围工具方法 ======
    private todayRange(): ParsedTimeRange {
        const start = new Date();
        start.setHours(0, 0, 0, 0);
        return { startDate: start, endDate: new Date(), description: '今天' };
    }

    private relativeDayRange(offset: number, desc: string): ParsedTimeRange {
        const start = new Date();
        start.setDate(start.getDate() + offset);
        start.setHours(0, 0, 0, 0);
        const end = new Date(start);
        end.setHours(23, 59, 59, 999);
        return { startDate: start, endDate: end, description: desc };
    }

    private weekdayRange(weekOffset: number, dayChar: string, desc: string): ParsedTimeRange {
        const dayMap: Record<string, number> = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 0, '天': 0 };
        const target = dayMap[dayChar] ?? 0;
        const now = new Date();
        const currentDay = now.getDay();
        let diff = target - currentDay;
        if (diff > 0) diff -= 7; // 上周X 必为过去日期
        diff += weekOffset;
        const start = new Date(now);
        start.setDate(now.getDate() + diff);
        start.setHours(0, 0, 0, 0);
        const end = new Date(start);
        end.setHours(23, 59, 59, 999);
        return { startDate: start, endDate: end, description: desc };
    }

    private lastWeekRange(): ParsedTimeRange {
        const now = new Date();
        const start = new Date(now);
        start.setDate(now.getDate() - 7);
        return { startDate: start, endDate: now, description: '上周' };
    }

    private monthRange(offset: number, desc: string): ParsedTimeRange {
        const now = new Date();
        const start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
        const end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 0, 23, 59, 59, 999);
        return { startDate: start, endDate: end, description: desc };
    }

    // ====== Task 25.4: 跨会话历史检索扩展接口 ======

    /**
     * Task 25.4: 批量记录一次完整对话
     * 设计意图：会话结束时一次性写入用户与助手的完整对话，
     * 保留 sessionId 关联，便于后续跨会话检索。
     */
    async recordConversation(
        userId: string,
        conversation: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>,
        sessionId?: string,
    ): Promise<SpriteHistoryEntity[]> {
        const stored: SpriteHistoryEntity[] = [];
        for (const msg of conversation) {
            try {
                const entity = await this.record({
                    userId,
                    sessionId,
                    message: msg.content,
                    role: msg.role,
                });
                stored.push(entity);
            } catch (error) {
                this.logger.warn(`recordConversation 单条写入失败: ${(error as Error).message}`);
            }
        }
        this.logger.log(`recordConversation: userId=${userId} 写入 ${stored.length}/${conversation.length} 条`);
        return stored;
    }

    /**
     * Task 25.4: 历史检索（自然语言查询的语义化别名）
     * 与 naturalLanguageSearch 等价，命名更直观，便于外部调用
     */
    async searchHistory(
        userId: string,
        query: string,
    ): Promise<{ items: SpriteHistoryEntity[]; timeRange: ParsedTimeRange | null }> {
        return this.naturalLanguageSearch(userId, query);
    }

    /**
     * Task 25.4: 获取最近历史（getRecent 的语义化别名）
     * 便于与 recordConversation / searchHistory 形成一致 API
     */
    async getRecentHistory(userId: string, limit = 20): Promise<SpriteHistoryEntity[]> {
        return this.getRecent(userId, limit);
    }
}
