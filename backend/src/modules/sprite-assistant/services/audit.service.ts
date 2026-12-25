import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between, LessThanOrEqual, MoreThanOrEqual } from 'typeorm';
import { LLMRouterService } from '../../ai/services/llm-router.service';
import { InteractionHistoryEntity } from '../entities/interaction-history.entity';

/**
 * 历史回溯审计服务（Task 28）
 *
 * 设计意图：
 * - recordInteraction：所有助手操作自动调用，记录交互历史
 * - getTimeline：按时间范围返回时间轴数据，支持分组
 * - searchHistory：自然语言查询历史，使用 LLM 解析意图
 *
 * 与 HermesService 区别：
 * - HermesService 侧重对话消息流，附加 intent/entities
 * - AuditService 侧重操作类型 (query/create/operate/analyze) + durationMs
 * - 二者共用 sprite_histories 表，本服务通过 InteractionHistoryEntity 视图访问
 *
 * 信息时效：截至 2026-07-16
 */

export interface RecordInteractionInput {
    userId: string;
    sessionId?: string;
    actionType: 'query' | 'create' | 'operate' | 'analyze';
    input: string;
    output: string;
    metadata?: Record<string, unknown>;
    durationMs?: number;
}

export interface TimelineEntry {
    id: string;
    timestamp: string;
    actionType: string;
    input: string;
    output: string;
    metadata: Record<string, unknown>;
    durationMs: number;
}

export interface TimelineGroup {
    date: string;
    entries: TimelineEntry[];
}

export interface SearchResult {
    items: TimelineEntry[];
    parsedIntent: {
        actionType?: string;
        startDate?: string;
        endDate?: string;
        keyword?: string;
    };
}

@Injectable()
export class AuditService {
    private readonly logger = new Logger(AuditService.name);

    constructor(
        @InjectRepository(InteractionHistoryEntity)
        private readonly historyRepo: Repository<InteractionHistoryEntity>,
        private readonly llmRouter: LLMRouterService,
    ) { }

    /** 记录交互历史 */
    async recordInteraction(input: RecordInteractionInput): Promise<InteractionHistoryEntity> {
        try {
            const entity = this.historyRepo.create({
                userId: input.userId,
                sessionId: input.sessionId,
                actionType: input.actionType,
                input: input.input,
                output: input.output,
                metadata: input.metadata || {},
                durationMs: input.durationMs || 0,
            });
            return await this.historyRepo.save(entity);
        } catch (error) {
            this.logger.error(
                `记录交互历史失败: ${(error as Error).message}`,
                (error as Error).stack,
            );
            throw error;
        }
    }

    /**
     * 获取时间轴
     * @param userId 用户 ID
     * @param dateRange 起止时间
     * @returns 按日期分组的时间轴
     */
    async getTimeline(
        userId: string,
        dateRange: { startDate?: Date; endDate?: Date } = {},
    ): Promise<TimelineGroup[]> {
        const where: Record<string, unknown> = { userId };
        if (dateRange.startDate && dateRange.endDate) {
            where.createdAt = Between(dateRange.startDate, dateRange.endDate);
        } else if (dateRange.startDate) {
            where.createdAt = MoreThanOrEqual(dateRange.startDate);
        } else if (dateRange.endDate) {
            where.createdAt = LessThanOrEqual(dateRange.endDate);
        }

        const records = await this.historyRepo.find({
            where,
            order: { createdAt: 'DESC' },
            take: 200,
        });

        // 按日期分组
        const groupMap = new Map<string, TimelineEntry[]>();
        for (const r of records) {
            const dateKey = r.createdAt.toISOString().slice(0, 10);
            if (!groupMap.has(dateKey)) {
                groupMap.set(dateKey, []);
            }
            groupMap.get(dateKey)!.push({
                id: r.id,
                timestamp: r.createdAt.toISOString(),
                actionType: r.actionType,
                input: r.input,
                output: r.output,
                metadata: r.metadata,
                durationMs: r.durationMs,
            });
        }

        return Array.from(groupMap.entries())
            .map(([date, entries]) => ({ date, entries }))
            .sort((a, b) => b.date.localeCompare(a.date));
    }

    /**
     * 自然语言查询历史
     * 例如："上周三我让你做了什么" → 时间范围 + 动作类型
     */
    async searchHistory(userId: string, query: string): Promise<SearchResult> {
        // 优先使用 LLM 解析意图
        let parsedIntent: SearchResult['parsedIntent'] = {};
        try {
            const systemPrompt = `你是历史查询解析助手。将用户输入转换为 JSON 查询条件。
输出格式：{"actionType": "query|create|operate|analyze?", "startDate": "ISO 8601?", "endDate": "ISO 8601?", "keyword": "string?"}
- 当前时间：${new Date().toISOString()}
- "上周三" 等相对时间需转为具体 ISO 日期
- 仅返回 JSON`;

            const result = await this.llmRouter.chat(query, {
                systemPrompt,
                temperature: 0.1,
                taskType: 'chat',
                strategy: 'low-cost',
                timeout: 8000,
            });

            const parsed = this.extractJson(result.content);
            if (parsed) {
                parsedIntent = {
                    actionType: typeof parsed.actionType === 'string' ? parsed.actionType : undefined,
                    startDate: typeof parsed.startDate === 'string' ? parsed.startDate : undefined,
                    endDate: typeof parsed.endDate === 'string' ? parsed.endDate : undefined,
                    keyword: typeof parsed.keyword === 'string' ? parsed.keyword : undefined,
                };
            }
        } catch (error) {
            this.logger.warn(`LLM 历史查询解析失败，降级到正则: ${(error as Error).message}`);
            parsedIntent = this.fallbackParseQuery(query);
        }

        // 执行查询
        const where: Record<string, unknown> = { userId };
        if (parsedIntent.actionType) where.actionType = parsedIntent.actionType;

        const qb = this.historyRepo
            .createQueryBuilder('h')
            .where('h.user_id = :userId', { userId })
            .orderBy('h.created_at', 'DESC')
            .take(50);

        if (parsedIntent.actionType) {
            qb.andWhere('h.action_type = :actionType', { actionType: parsedIntent.actionType });
        }
        if (parsedIntent.startDate) {
            qb.andWhere('h.created_at >= :startDate', { startDate: new Date(parsedIntent.startDate) });
        }
        if (parsedIntent.endDate) {
            qb.andWhere('h.created_at <= :endDate', { endDate: new Date(parsedIntent.endDate) });
        }
        if (parsedIntent.keyword) {
            qb.andWhere('(h.input LIKE :kw OR h.output LIKE :kw)', { kw: `%${parsedIntent.keyword}%` });
        }

        const records = await qb.getMany();
        return {
            items: records.map((r) => ({
                id: r.id,
                timestamp: r.createdAt.toISOString(),
                actionType: r.actionType,
                input: r.input,
                output: r.output,
                metadata: r.metadata,
                durationMs: r.durationMs,
            })),
            parsedIntent,
        };
    }

    /** 从 LLM 输出提取 JSON */
    private extractJson(content: string): Record<string, unknown> | null {
        try {
            const match = content.match(/\{[\s\S]*\}/);
            if (!match) return null;
            return JSON.parse(match[0]) as Record<string, unknown>;
        } catch {
            return null;
        }
    }

    /** 正则降级解析查询意图 */
    private fallbackParseQuery(query: string): SearchResult['parsedIntent'] {
        const result: SearchResult['parsedIntent'] = {};
        const now = new Date();

        if (/查询|查/.test(query)) result.actionType = 'query';
        else if (/创建|生成/.test(query)) result.actionType = 'create';
        else if (/操作|执行/.test(query)) result.actionType = 'operate';
        else if (/分析/.test(query)) result.actionType = 'analyze';

        if (/今天/.test(query)) {
            const start = new Date(now);
            start.setHours(0, 0, 0, 0);
            result.startDate = start.toISOString();
        } else if (/昨天/.test(query)) {
            const start = new Date(now);
            start.setDate(start.getDate() - 1);
            start.setHours(0, 0, 0, 0);
            const end = new Date(start);
            end.setHours(23, 59, 59, 999);
            result.startDate = start.toISOString();
            result.endDate = end.toISOString();
        } else if (/上周/.test(query)) {
            const start = new Date(now);
            start.setDate(start.getDate() - 7);
            result.startDate = start.toISOString();
        }

        // 关键字：去除时间/动作词
        const keyword = query
            .replace(/今天|昨天|上周|本周|本月|上月/g, '')
            .replace(/查询|创建|生成|操作|执行|分析|我让你做了什么|问了什么/g, '')
            .trim();
        if (keyword.length >= 2) result.keyword = keyword;

        return result;
    }
}
