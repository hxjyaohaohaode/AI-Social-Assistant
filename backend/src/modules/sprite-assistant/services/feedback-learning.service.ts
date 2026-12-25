import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { FeedbackRecordEntity } from '../entities/feedback-record.entity';

/**
 * 反馈学习服务（Task 29）
 *
 * 设计意图：
 * - recordFeedback：记录点赞 / 点踩
 * - learnFromFeedback：分析反馈模式，提取偏好规则
 * - getLearningProgress：返回学习进度（已学习数 / 规则数 / 学习曲线）
 *
 * 偏好规则示例：
 * - 用户偏好简洁回复（点踩了长度 > 500 的回复）
 * - 用户偏好带数据（点赞了含数字的回复）
 * - 用户偏好分步骤（点赞了含 "1." "2." 的回复）
 *
 * 局限性声明：
 * - 当前为基于规则的轻量学习
 * - 真正的强化学习需离线训练 pipeline
 * - preferenceRules 注入 systemPrompt 通过 getPreferenceRules() 供 ChatService 使用
 *
 * 信息时效：截至 2026-07-16
 */

export interface FeedbackInput {
    userId: string;
    messageId: string;
    feedbackType: 'like' | 'dislike';
    messageContent: string;
    responseContent: string;
    context?: Record<string, unknown>;
    comment?: string;
}

export interface PreferenceRule {
    id: string;
    description: string;
    confidence: number;
    source: 'length' | 'format' | 'data' | 'stepwise' | 'tone';
}

export interface LearningProgress {
    totalFeedback: number;
    learnedCount: number;
    likeCount: number;
    dislikeCount: number;
    preferenceRules: PreferenceRule[];
    learningCurve: Array<{ date: string; likes: number; dislikes: number }>;
    recentLearned: FeedbackRecordEntity[];
}

/** 偏好规则提取器 */
interface RuleExtractor {
    id: string;
    source: PreferenceRule['source'];
    description: string;
    /** 返回 0-1 的匹配度，0 表示不匹配 */
    match: (records: FeedbackRecordEntity[]) => number;
}

@Injectable()
export class FeedbackLearningService {
    private readonly logger = new Logger(FeedbackLearningService.name);

    /** 规则提取器：每条规则根据反馈数据返回匹配度 */
    private readonly ruleExtractors: RuleExtractor[] = [
        {
            id: 'prefer-concise',
            source: 'length',
            description: '用户偏好简洁回复（点踩了长度 > 500 的回复）',
            match: (records) => {
                const dislikes = records.filter((r) => r.feedbackType === 'dislike');
                if (dislikes.length < 2) return 0;
                const longDisliked = dislikes.filter((r) => r.responseContent.length > 500).length;
                return longDisliked / dislikes.length;
            },
        },
        {
            id: 'prefer-detailed',
            source: 'length',
            description: '用户偏好详细回复（点赞了长度 > 300 的回复）',
            match: (records) => {
                const likes = records.filter((r) => r.feedbackType === 'like');
                if (likes.length < 2) return 0;
                const longLiked = likes.filter((r) => r.responseContent.length > 300).length;
                return longLiked / likes.length;
            },
        },
        {
            id: 'prefer-with-data',
            source: 'data',
            description: '用户偏好带数据的回复（点赞了含数字/百分比的回复）',
            match: (records) => {
                const likes = records.filter((r) => r.feedbackType === 'like');
                if (likes.length < 2) return 0;
                const withData = likes.filter((r) => /\d+%|\d+\.?\d*[万千百亿]/.test(r.responseContent)).length;
                return withData / likes.length;
            },
        },
        {
            id: 'prefer-stepwise',
            source: 'stepwise',
            description: '用户偏好分步骤回复（点赞了含 "1." "2." 的回复）',
            match: (records) => {
                const likes = records.filter((r) => r.feedbackType === 'like');
                if (likes.length < 2) return 0;
                const stepwise = likes.filter((r) => /\n\s*[1-9][．.、]/.test(r.responseContent)).length;
                return stepwise / likes.length;
            },
        },
        {
            id: 'prefer-friendly-tone',
            source: 'tone',
            description: '用户偏好亲和语气（点赞了含"您"/"可以"的回复）',
            match: (records) => {
                const likes = records.filter((r) => r.feedbackType === 'like');
                if (likes.length < 2) return 0;
                const friendly = likes.filter((r) => /您|可以|建议/.test(r.responseContent)).length;
                return friendly / likes.length;
            },
        },
    ];

    /** 阈值：匹配度 >= 0.6 才视为偏好规则 */
    private readonly ruleThreshold = 0.6;

    constructor(
        @InjectRepository(FeedbackRecordEntity)
        private readonly feedbackRepo: Repository<FeedbackRecordEntity>,
    ) { }

    /** 记录反馈 */
    async recordFeedback(input: FeedbackInput): Promise<FeedbackRecordEntity> {
        try {
            const entity = this.feedbackRepo.create({
                userId: input.userId,
                messageId: input.messageId,
                feedbackType: input.feedbackType,
                messageContent: input.messageContent,
                responseContent: input.responseContent,
                context: input.context || {},
                comment: input.comment,
                learned: false,
            });
            return await this.feedbackRepo.save(entity);
        } catch (error) {
            this.logger.error(
                `记录反馈失败: ${(error as Error).message}`,
                (error as Error).stack,
            );
            throw error;
        }
    }

    /**
     * 分析反馈模式，提取偏好规则
     * @param userId 用户 ID
     * @returns 命中的偏好规则列表 + 被消费的反馈记录 ID 列表
     */
    async learnFromFeedback(
        userId: string,
    ): Promise<{ rules: PreferenceRule[]; consumedIds: string[] }> {
        const unlearned = await this.feedbackRepo.find({
            where: { userId, learned: false },
            order: { createdAt: 'ASC' },
            take: 100,
        });

        if (unlearned.length === 0) {
            return { rules: [], consumedIds: [] };
        }

        // 应用所有规则提取器
        const rules: PreferenceRule[] = [];
        for (const extractor of this.ruleExtractors) {
            const confidence = extractor.match(unlearned);
            if (confidence >= this.ruleThreshold) {
                rules.push({
                    id: extractor.id,
                    description: extractor.description,
                    confidence: Math.round(confidence * 100) / 100,
                    source: extractor.source,
                });
            }
        }

        // 标记为已学习
        const consumedIds = unlearned.map((r) => r.id);
        await this.feedbackRepo.update(consumedIds, { learned: true });
        this.logger.log(
            `反馈学习完成 userId=${userId} 消费 ${consumedIds.length} 条，提取规则 ${rules.length} 条`,
        );

        return { rules, consumedIds };
    }

    /** 获取学习进度 */
    async getLearningProgress(userId: string): Promise<LearningProgress> {
        const all = await this.feedbackRepo.find({
            where: { userId },
            order: { createdAt: 'DESC' },
            take: 500,
        });

        const totalFeedback = all.length;
        const learnedCount = all.filter((r) => r.learned).length;
        const likeCount = all.filter((r) => r.feedbackType === 'like').length;
        const dislikeCount = totalFeedback - likeCount;

        // 重新计算偏好规则（基于全量数据）
        const preferenceRules: PreferenceRule[] = [];
        for (const extractor of this.ruleExtractors) {
            const confidence = extractor.match(all);
            if (confidence >= this.ruleThreshold) {
                preferenceRules.push({
                    id: extractor.id,
                    description: extractor.description,
                    confidence: Math.round(confidence * 100) / 100,
                    source: extractor.source,
                });
            }
        }

        // 学习曲线：按日期分组统计 likes/dislikes（最近 14 天）
        const learningCurve = this.buildLearningCurve(all);
        const recentLearned = all.filter((r) => r.learned).slice(0, 10);

        return {
            totalFeedback,
            learnedCount,
            likeCount,
            dislikeCount,
            preferenceRules,
            learningCurve,
            recentLearned,
        };
    }

    /**
     * 获取偏好规则的 systemPrompt 注入片段
     * 设计意图：供 ChatService 在调用 LLM 前注入到 systemPrompt 末尾
     */
    async getPreferenceRulesPrompt(userId: string): Promise<string> {
        const progress = await this.getLearningProgress(userId);
        if (progress.preferenceRules.length === 0) return '';
        const rulesText = progress.preferenceRules
            .map((r) => `- ${r.description}（置信度 ${r.confidence}）`)
            .join('\n');
        return `\n\n[用户偏好规则]\n${rulesText}`;
    }

    /** 构建学习曲线（最近 14 天） */
    private buildLearningCurve(
        records: FeedbackRecordEntity[],
    ): Array<{ date: string; likes: number; dislikes: number }> {
        const now = new Date();
        const curve: Array<{ date: string; likes: number; dislikes: number }> = [];
        for (let i = 13; i >= 0; i--) {
            const day = new Date(now);
            day.setDate(day.getDate() - i);
            const dateKey = day.toISOString().slice(0, 10);
            const dayRecords = records.filter(
                (r) => r.createdAt.toISOString().slice(0, 10) === dateKey,
            );
            curve.push({
                date: dateKey,
                likes: dayRecords.filter((r) => r.feedbackType === 'like').length,
                dislikes: dayRecords.filter((r) => r.feedbackType === 'dislike').length,
            });
        }
        return curve;
    }
}
