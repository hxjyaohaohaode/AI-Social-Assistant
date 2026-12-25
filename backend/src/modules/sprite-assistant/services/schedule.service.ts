import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThanOrEqual, In } from 'typeorm';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ScheduleReminderEntity } from '../entities/schedule-reminder.entity';
import { LLMRouterService } from '../../ai/services/llm-router.service';

/**
 * 日程提醒服务（Task 27）
 *
 * 设计意图：
 * - parseNaturalLanguageSchedule：使用 LLM 解析中文时间表达为具体 DateTime
 * - createReminder：创建提醒，落库并返回
 * - @Cron 每分钟扫描到期提醒，标记 fired 状态供前端轮询
 * - optimizeSchedule：根据优先级 + 截止 + 预估耗时输出排序建议
 *
 * 局限性声明：
 * - LLM 时间解析依赖 Provider 可用性，失败时降级到正则匹配
 * - Cron 任务仅在单实例生效，多实例部署需使用分布式锁 [需实测验证]
 *
 * 信息时效：截至 2026-07-16
 */

export interface ParsedSchedule {
    title: string;
    dueAt: string;
    priority: 'high' | 'medium' | 'low';
    description?: string;
    notifyBefore?: number;
}

export interface CreateReminderInput {
    userId: string;
    title: string;
    description?: string;
    dueAt: string;
    notifyBefore?: number;
    priority?: 'high' | 'medium' | 'low';
    relatedTaskId?: string;
    estimatedMinutes?: number;
}

export interface OptimizedScheduleItem {
    reminder: ScheduleReminderEntity;
    order: number;
    reason: string;
}

export interface ScheduleNotification {
    id: string;
    title: string;
    description: string;
    dueAt: string;
    priority: string;
}

@Injectable()
export class ScheduleService {
    private readonly logger = new Logger(ScheduleService.name);

    constructor(
        @InjectRepository(ScheduleReminderEntity)
        private readonly reminderRepo: Repository<ScheduleReminderEntity>,
        private readonly llmRouter: LLMRouterService,
    ) { }

    /**
     * 自然语言解析为日程结构
     * 支持：明天9点 / 后天14:30 / 2026-07-20 14:00 / 下午茶时间 / 下周一上午
     */
    async parseNaturalLanguageSchedule(text: string): Promise<ParsedSchedule> {
        // 优先尝试 LLM 解析（更智能，覆盖模糊时间）
        try {
            const systemPrompt = `你是日程解析助手。将用户输入的自然语言日程转换为 JSON。
输出格式：{"title": string, "dueAt": "ISO 8601", "priority": "high|medium|low", "description": string?, "notifyBefore": number?}
- dueAt 必须是未来时间的 ISO 8601 字符串
- 当前时间：${new Date().toISOString()}
- 模糊时间如"下午茶时间"映射为 15:00
- 仅返回 JSON，不要额外说明`;

            const result = await this.llmRouter.chat(text, {
                systemPrompt,
                temperature: 0.1,
                taskType: 'chat',
                strategy: 'low-cost',
                timeout: 8000,
            });

            const parsed = this.extractJson(result.content);
            if (parsed && parsed.title && parsed.dueAt) {
                return {
                    title: String(parsed.title),
                    dueAt: String(parsed.dueAt),
                    priority: (parsed.priority as 'high' | 'medium' | 'low') || 'medium',
                    description: parsed.description ? String(parsed.description) : undefined,
                    notifyBefore: typeof parsed.notifyBefore === 'number' ? parsed.notifyBefore : 5,
                };
            }
        } catch (error) {
            this.logger.warn(`LLM 日程解析失败，降级到正则: ${(error as Error).message}`);
        }

        // 降级：正则匹配常见中文时间表达
        return this.fallbackParse(text);
    }

    /** 创建提醒 */
    async createReminder(input: CreateReminderInput): Promise<ScheduleReminderEntity> {
        const entity = this.reminderRepo.create({
            userId: input.userId,
            title: input.title,
            description: input.description,
            dueAt: new Date(input.dueAt),
            notifyBefore: input.notifyBefore ?? 0,
            priority: input.priority || 'medium',
            status: 'pending',
            relatedTaskId: input.relatedTaskId,
            estimatedMinutes: input.estimatedMinutes,
        });
        return this.reminderRepo.save(entity);
    }

    /** 更新提醒 */
    async updateReminder(
        id: string,
        updates: Partial<CreateReminderInput>,
    ): Promise<ScheduleReminderEntity | null> {
        const existing = await this.reminderRepo.findOne({ where: { id } });
        if (!existing) return null;
        Object.assign(existing, {
            ...updates,
            dueAt: updates.dueAt ? new Date(updates.dueAt) : existing.dueAt,
        });
        return this.reminderRepo.save(existing);
    }

    /** 删除提醒 */
    async deleteReminder(id: string): Promise<boolean> {
        const result = await this.reminderRepo.delete(id);
        return (result.affected || 0) > 0;
    }

    /** 获取用户提醒列表 */
    async listReminders(
        userId: string,
        filters: { status?: string; priority?: string } = {},
    ): Promise<ScheduleReminderEntity[]> {
        const where: Record<string, unknown> = { userId };
        if (filters.status) where.status = filters.status;
        if (filters.priority) where.priority = filters.priority;
        return this.reminderRepo.find({
            where,
            order: { dueAt: 'ASC' },
        });
    }

    /**
     * 每分钟扫描到期提醒，将 pending 转 fired
     * 设计意图：避免重复触发，使用 status 过滤
     */
    @Cron(CronExpression.EVERY_MINUTE)
    async scanDueReminders(): Promise<void> {
        try {
            const now = new Date();
            const dueReminders = await this.reminderRepo.find({
                where: {
                    status: 'pending' as const,
                    dueAt: LessThanOrEqual(now),
                },
                take: 50,
            });
            if (dueReminders.length === 0) return;
            for (const r of dueReminders) {
                r.status = 'fired';
            }
            await this.reminderRepo.save(dueReminders);
            this.logger.log(`扫描到期提醒 ${dueReminders.length} 条`);
        } catch (error) {
            this.logger.error(`扫描到期提醒失败: ${(error as Error).message}`);
        }
    }

    /** 获取用户的通知（已 fired 但未 completed 的提醒） */
    async getNotifications(userId: string): Promise<ScheduleNotification[]> {
        const reminders = await this.reminderRepo.find({
            where: {
                userId,
                status: 'fired' as const,
            },
            order: { dueAt: 'DESC' },
            take: 20,
        });
        return reminders.map((r) => ({
            id: r.id,
            title: r.title,
            description: r.description || '',
            dueAt: r.dueAt.toISOString(),
            priority: r.priority,
        }));
    }

    /** 标记通知为已读（completed） */
    async markCompleted(id: string): Promise<void> {
        await this.reminderRepo.update(id, { status: 'completed' });
    }

    /**
     * AI 优化日程排序
     * 规则：优先级 > 截止紧迫度 > 预估耗时（短的优先）
     */
    async optimizeSchedule(userId: string): Promise<OptimizedScheduleItem[]> {
        const pending = await this.reminderRepo.find({
            where: {
                userId,
                status: In(['pending', 'fired'] as const),
            },
            order: { dueAt: 'ASC' },
        });
        if (pending.length === 0) return [];

        const priorityWeight = { high: 3, medium: 2, low: 1 };

        const sorted = [...pending].sort((a, b) => {
            // 1. 优先级降序
            const pA = priorityWeight[a.priority];
            const pB = priorityWeight[b.priority];
            if (pA !== pB) return pB - pA;
            // 2. 截止时间升序
            const tA = a.dueAt.getTime();
            const tB = b.dueAt.getTime();
            if (tA !== tB) return tA - tB;
            // 3. 预估耗时升序（短的先做）
            return (a.estimatedMinutes || 30) - (b.estimatedMinutes || 30);
        });

        return sorted.map((reminder, idx) => ({
            reminder,
            order: idx + 1,
            reason: this.buildOptimizeReason(reminder, idx + 1),
        }));
    }

    /** 构建优化理由 */
    private buildOptimizeReason(reminder: ScheduleReminderEntity, order: number): string {
        const priorityLabel = { high: '高', medium: '中', low: '低' }[reminder.priority];
        const dueIn = Math.max(0, Math.floor((reminder.dueAt.getTime() - Date.now()) / 60000));
        return `第 ${order} 顺位：${priorityLabel}优先级，距截止 ${dueIn} 分钟，预估 ${reminder.estimatedMinutes || 30} 分钟`;
    }

    /** 从 LLM 输出中提取 JSON（容忍前后多余文本） */
    private extractJson(content: string): Record<string, unknown> | null {
        try {
            const match = content.match(/\{[\s\S]*\}/);
            if (!match) return null;
            return JSON.parse(match[0]) as Record<string, unknown>;
        } catch {
            return null;
        }
    }

    /** 正则降级解析：覆盖常见中文时间表达 */
    private fallbackParse(text: string): ParsedSchedule {
        const now = new Date();
        const date = new Date(now);
        let matched = false;

        // N分钟后
        let m = text.match(/(\d+)\s*分钟后/);
        if (m) {
            date.setMinutes(date.getMinutes() + parseInt(m[1], 10));
            matched = true;
        }
        // N小时后
        if (!matched) {
            m = text.match(/(\d+)\s*小时后/);
            if (m) {
                date.setHours(date.getHours() + parseInt(m[1], 10));
                matched = true;
            }
        }
        // 明天 N点
        if (!matched) {
            m = text.match(/明天\s*(\d{1,2})\s*[点时](?:\s*(\d{1,2})\s*分?)?/);
            if (m) {
                date.setDate(date.getDate() + 1);
                date.setHours(parseInt(m[1], 10), m[2] ? parseInt(m[2], 10) : 0, 0, 0);
                matched = true;
            }
        }
        // 后天 N点
        if (!matched) {
            m = text.match(/后天\s*(\d{1,2})\s*[点时](?:\s*(\d{1,2})\s*分?)?/);
            if (m) {
                date.setDate(date.getDate() + 2);
                date.setHours(parseInt(m[1], 10), m[2] ? parseInt(m[2], 10) : 0, 0, 0);
                matched = true;
            }
        }
        // 今天 N点
        if (!matched) {
            m = text.match(/今天\s*(\d{1,2})\s*[点时](?:\s*(\d{1,2})\s*分?)?/);
            if (m) {
                date.setHours(parseInt(m[1], 10), m[2] ? parseInt(m[2], 10) : 0, 0, 0);
                matched = true;
            }
        }
        // 下周X N点
        if (!matched) {
            m = text.match(/下周([一二三四五六日天])\s*(\d{1,2})\s*[点时]?/);
            if (m) {
                const dayMap: Record<string, number> = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 0, '天': 0 };
                const target = dayMap[m[1]] ?? 0;
                const currentDay = date.getDay();
                let diff = target - currentDay;
                if (diff <= 0) diff += 7;
                date.setDate(date.getDate() + diff);
                date.setHours(parseInt(m[2], 10), 0, 0, 0);
                matched = true;
            }
        }
        // ISO 日期 YYYY-MM-DD HH:mm
        if (!matched) {
            m = text.match(/(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{1,2})/);
            if (m) {
                date.setFullYear(
                    parseInt(m[1], 10),
                    parseInt(m[2], 10) - 1,
                    parseInt(m[3], 10),
                );
                date.setHours(parseInt(m[4], 10), parseInt(m[5], 10), 0, 0);
                matched = true;
            }
        }

        // 提取标题：去掉时间词
        const title = text
            .replace(/(明天|后天|今天|下周[一二三四五六日天])?\s*\d{1,2}\s*[点时](\s*\d{1,2}\s*分?)?/g, '')
            .replace(/\d{4}-\d{1,2}-\d{1,2}[ T]\d{1,2}:\d{1,2}/g, '')
            .replace(/\d+\s*(分钟|小时)后/g, '')
            .replace(/提醒我/g, '')
            .replace(/^[，,、\s]+|[\s，,、]+$/g, '')
            .trim() || '日程提醒';

        if (!matched) {
            // 完全无法解析，默认 1 小时后
            date.setHours(date.getHours() + 1);
        }

        return {
            title,
            dueAt: date.toISOString(),
            priority: 'medium',
            notifyBefore: 5,
        };
    }
}
