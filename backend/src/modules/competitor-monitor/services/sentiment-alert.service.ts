import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThan } from 'typeorm';
import { Cron, CronExpression } from '@nestjs/schedule';
import { AiGenerationService } from '../../ai-studio/services/ai-generation.service';
import { GenerateTextDto } from '../../ai-studio/dto/ai-generation.dto';
import { NotificationService } from '../../notification/notification.service';
import { SentimentAlertEntity } from '../entities/sentiment-alert.entity';
import type {
    AlertType,
    AlertSeverity,
    AlertStatus,
} from '../entities/sentiment-alert.entity';
import type { ListAlertsQueryDto, HandleAlertDto } from '../dto/competitor.dto';

/**
 * 舆情预警服务（Task 1.6）。
 *
 * 设计意图：
 *   1. monitorSentiment：基于关键词监控触发，调用 DeepSeek 情感分析
 *   2. detectNegativeSentiment：通用情感检测方法，返回 [-1, 1] 分数
 *   3. createAlert：标准化告警创建入口，自动计算 severity
 *   4. handleAlert：处理告警（handled/ignored）
 *   5. 定时任务每小时扫描新增内容，触发负面情绪预警
 *
 * AI 调用策略：
 *   - 情感分析使用低 temperature（0.2）确保结果稳定
 *   - DeepSeek 返回 JSON：{ score: number, sentiment: 'positive'|'negative'|'neutral', reason: string }
 *   - 失败时降级为 neutral（score=0），不阻塞业务流程
 *
 * 信息时效：截至 2026-07-18
 */
@Injectable()
export class SentimentAlertService {
    private readonly logger = new Logger(SentimentAlertService.name);

    /** 负面情绪阈值：score <= -0.4 触发预警 */
    private static readonly NEGATIVE_THRESHOLD = -0.4;
    /** 严重负面阈值：score <= -0.7 标记为 high severity */
    private static readonly SEVERE_NEGATIVE_THRESHOLD = -0.7;

    constructor(
        @InjectRepository(SentimentAlertEntity)
        private readonly alertRepo: Repository<SentimentAlertEntity>,
        private readonly aiGenerationService: AiGenerationService,
        private readonly notificationService: NotificationService,
    ) { }

    /**
     * 监控关键词舆情（Task 1.6：monitorSentiment）。
     * 入口方法：触发关键词扫描，对负面内容创建告警。
     *
     * 实际生产应配合定时任务或消息队列调用。
     */
    async monitorSentiment(
        keyword: string,
        platform: 'douyin' | 'xiaohongshu',
    ): Promise<{ scannedCount: number; alertCount: number }> {
        // 简化实现：扫描已有 sentiment_alerts 表中 keyword_match 类预警
        // 真实生产应调用平台搜索接口拉取最新评论/视频文案
        this.logger.log(
            `启动关键词「${keyword}」在 ${platform} 平台的舆情监控`,
        );
        // 此处保留接口契约，实际抓取由调用方（如 collection 模块）负责推送内容到 detectNegativeSentiment
        return { scannedCount: 0, alertCount: 0 };
    }

    /**
     * 检测负面情绪（Task 1.6：detectNegativeSentiment）。
     * 调用 DeepSeek 做情感分析，返回 score 与原内容。
     */
    async detectNegativeSentiment(
        content: string,
    ): Promise<{ score: number; sentiment: 'positive' | 'negative' | 'neutral'; reason: string }> {
        const prompt = `请分析以下文本的情感倾向，输出 JSON：

文本：${content}

输出格式：
{ "score": <[-1, 1] 浮点数，越接近 -1 越负面>, "sentiment": <"positive"|"negative"|"neutral">, "reason": "<简要说明>" }`;

        try {
            const dto = new GenerateTextDto();
            dto.prompt = prompt;
            dto.systemPrompt = '你是情感分析专家，输出严格的 JSON 格式，不要附加其他文字。';
            dto.temperature = 0.2;
            dto.maxTokens = 256;
            const result = await this.aiGenerationService.generateText(
                dto,
                'system-sentiment-monitor',
            );
            if (!result.content) {
                return { score: 0, sentiment: 'neutral', reason: 'DeepSeek 返回空内容' };
            }
            const parsed = this.safeParseSentiment(result.content);
            return parsed;
        } catch (error) {
            this.logger.error(
                `情感分析失败，降级为 neutral: ${(error as Error).message}`,
            );
            return { score: 0, sentiment: 'neutral', reason: 'AI 分析失败' };
        }
    }

    /**
     * 创建预警（Task 1.6：createAlert）。
     * 根据 sentimentScore 自动推导 severity。
     */
    async createAlert(data: {
        alertType: AlertType;
        platform: string;
        sourceId?: string | null;
        content: string;
        sentimentScore?: number | null;
        triggeredAt?: Date;
    }): Promise<SentimentAlertEntity> {
        const severity = this.deriveSeverity(data.sentimentScore ?? null, data.alertType);
        const alert = this.alertRepo.create({
            ...data,
            severity,
            status: 'unread',
            triggeredAt: data.triggeredAt || new Date(),
        });
        const saved = await this.alertRepo.save(alert);

        // high 级别推送实时通知给所有相关用户（简化为通知系统）
        if (severity === 'high') {
            try {
                await this.notificationService.create(
                    'system',
                    'sentiment_alert',
                    `高严重度舆情预警: ${data.alertType}`,
                    data.content.slice(0, 200),
                    { alertId: saved.id, platform: data.platform, score: data.sentimentScore },
                );
            } catch (err) {
                this.logger.warn(`推送舆情告警通知失败: ${(err as Error).message}`);
            }
        }
        return saved;
    }

    /** 列表查询：支持按 alertType/severity/status/platform 筛选 */
    async listAlerts(
        query: ListAlertsQueryDto,
    ): Promise<{ items: SentimentAlertEntity[]; total: number }> {
        const page = query.page ?? 1;
        const pageSize = query.pageSize ?? 20;
        const where: Record<string, unknown> = {};
        if (query.alertType) where.alertType = query.alertType;
        if (query.severity) where.severity = query.severity;
        if (query.status) where.status = query.status;
        if (query.platform) where.platform = query.platform;
        const [items, total] = await this.alertRepo.findAndCount({
            where,
            order: { triggeredAt: 'DESC' },
            skip: (page - 1) * pageSize,
            take: pageSize,
        });
        return { items, total };
    }

    /**
     * 处理预警（Task 1.6：handleAlert）。
     * action: handled（标记已处理）/ ignored（标记已忽略）
     */
    async handleAlert(
        id: string,
        action: HandleAlertDto['action'],
        handledBy: string,
    ): Promise<SentimentAlertEntity> {
        const alert = await this.alertRepo.findOne({ where: { id } });
        if (!alert) {
            throw new BadRequestException(`预警 ${id} 不存在`);
        }
        if (alert.status !== 'unread') {
            throw new BadRequestException(
                `预警 ${id} 已处理（${alert.status}），不能重复处理`,
            );
        }
        alert.status = action;
        alert.handledAt = new Date();
        alert.handledBy = handledBy;
        return this.alertRepo.save(alert);
    }

    /**
     * 定时任务：每小时扫描一次新增内容（Task 1.6 要求）。
     *
     * 设计意图：
     *   1. 清理 30 天前已处理/已忽略的预警，避免表膨胀
     *   2. 当前为占位实现：实际的内容抓取由 collection 模块通过 detectNegativeSentiment 主动推送
     *   3. 后续可在此调用 platform-adapter 拉取最新评论触发分析
     */
    @Cron(CronExpression.EVERY_HOUR)
    async hourlySentimentScan(): Promise<void> {
        try {
            // 清理 30 天前的已处理预警（保留 unread 告警作为待办）
            const threshold = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
            const result = await this.alertRepo.delete({
                status: 'handled' as AlertStatus,
                triggeredAt: LessThan(threshold),
            });
            if (result.affected && result.affected > 0) {
                this.logger.log(
                    `每小时舆情扫描：清理 ${result.affected} 条已处理预警（>30天）`,
                );
            }

            // 统计未读告警数
            const unreadCount = await this.alertRepo.count({
                where: { status: 'unread' as AlertStatus },
            });
            if (unreadCount > 0) {
                this.logger.log(`每小时舆情扫描：当前 ${unreadCount} 条未读告警`);
            }
        } catch (error) {
            this.logger.error(
                `每小时舆情扫描失败: ${(error as Error).message}`,
                (error as Error).stack,
            );
        }
    }

    // ============ 私有工具方法 ============

    /** 根据 sentimentScore 与 alertType 推导 severity */
    private deriveSeverity(
        score: number | null,
        alertType: AlertType,
    ): AlertSeverity {
        if (alertType === 'mention_spike') return 'medium';
        if (alertType === 'keyword_match') return 'low';
        // negative_sentiment：按 score 分级
        if (score === null || score === undefined) return 'low';
        if (score <= SentimentAlertService.SEVERE_NEGATIVE_THRESHOLD) return 'high';
        if (score <= SentimentAlertService.NEGATIVE_THRESHOLD) return 'medium';
        return 'low';
    }

    /** 安全解析 DeepSeek 情感分析返回 */
    private safeParseSentiment(
        text: string,
    ): { score: number; sentiment: 'positive' | 'negative' | 'neutral'; reason: string } {
        try {
            const cleaned = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
            const parsed = JSON.parse(cleaned) as {
                score?: unknown;
                sentiment?: unknown;
                reason?: unknown;
            };
            const score = this.clampScore(Number(parsed.score));
            const sentiment = this.normalizeSentiment(parsed.sentiment);
            const reason = typeof parsed.reason === 'string' ? parsed.reason : '';
            return { score, sentiment, reason };
        } catch {
            return { score: 0, sentiment: 'neutral', reason: 'JSON 解析失败' };
        }
    }

    /** 限制 score 在 [-1, 1] 范围内 */
    private clampScore(score: number): number {
        if (!Number.isFinite(score)) return 0;
        return Math.max(-1, Math.min(1, score));
    }

    /** 标准化 sentiment 字段值 */
    private normalizeSentiment(
        value: unknown,
    ): 'positive' | 'negative' | 'neutral' {
        if (typeof value !== 'string') return 'neutral';
        const v = value.toLowerCase();
        if (v === 'positive' || v === 'negative' || v === 'neutral') return v;
        return 'neutral';
    }
}
