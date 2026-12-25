import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PersonalityFeedbackEntity } from '../entities/personality-feedback.entity';

/**
 * 人格学习服务（Task 23.3）
 *
 * 设计意图：
 * - 收集用户对各人格回复的点赞 / 点踩反馈
 * - 统计各人格的反馈分布与近期趋势，指导表达方式微调
 * - 近期趋势：最近 7 天 vs 之前 7 天的 like 率变化
 *
 * 局限性声明：当前为统计聚合，未接入 LLM 自动微调；
 * 后续可基于反馈数据生成人格 systemPrompt 的增量补丁。[未经外部交叉验证]
 */
export interface PersonalityFeedbackInput {
    personalityId: string;
    userId: string;
    feedbackType: 'like' | 'dislike';
    messageContent: string;
    responseContent: string;
    comment?: string;
}

export interface PersonalityStats {
    personalityId: string;
    total: number;
    likes: number;
    dislikes: number;
    likeRate: number;
    /** 近 7 天 like 率 */
    recentLikeRate: number;
    /** 前 7 天 like 率（用于对比趋势） */
    previousLikeRate: number;
    /** 趋势：improving / declining / stable */
    trend: 'improving' | 'declining' | 'stable';
}

@Injectable()
export class PersonalityLearningService {
    private readonly logger = new Logger(PersonalityLearningService.name);

    constructor(
        @InjectRepository(PersonalityFeedbackEntity)
        private readonly feedbackRepo: Repository<PersonalityFeedbackEntity>,
    ) { }

    /** 记录人格反馈 */
    async recordFeedback(input: PersonalityFeedbackInput): Promise<PersonalityFeedbackEntity> {
        try {
            const entity = this.feedbackRepo.create({
                personalityId: input.personalityId,
                userId: input.userId,
                feedbackType: input.feedbackType,
                messageContent: input.messageContent,
                responseContent: input.responseContent,
                comment: input.comment,
            });
            const saved = await this.feedbackRepo.save(entity);
            this.logger.log(
                `人格反馈记录: personality=${input.personalityId} type=${input.feedbackType}`,
            );
            return saved;
        } catch (error) {
            this.logger.error(
                `记录人格反馈失败: ${(error as Error).message}`,
                (error as Error).stack,
            );
            throw error;
        }
    }

    /** 获取人格反馈统计 */
    async getPersonalityStats(personalityId: string): Promise<PersonalityStats> {
        const now = new Date();
        const sevenDaysAgo = new Date(now.getTime() - 7 * 86400_000);
        const fourteenDaysAgo = new Date(now.getTime() - 14 * 86400_000);

        const allFeedback = await this.feedbackRepo.find({
            where: { personalityId },
            order: { createdAt: 'DESC' },
        });

        const total = allFeedback.length;
        const likes = allFeedback.filter((f) => f.feedbackType === 'like').length;
        const dislikes = total - likes;
        const likeRate = total > 0 ? likes / total : 0;

        const recentFeedback = allFeedback.filter((f) => f.createdAt >= sevenDaysAgo);
        const previousFeedback = allFeedback.filter(
            (f) => f.createdAt >= fourteenDaysAgo && f.createdAt < sevenDaysAgo,
        );

        const recentLikeRate = this.calcLikeRate(recentFeedback);
        const previousLikeRate = this.calcLikeRate(previousFeedback);

        const trend = this.determineTrend(recentLikeRate, previousLikeRate);

        return {
            personalityId,
            total,
            likes,
            dislikes,
            likeRate: Math.round(likeRate * 100) / 100,
            recentLikeRate: Math.round(recentLikeRate * 100) / 100,
            previousLikeRate: Math.round(previousLikeRate * 100) / 100,
            trend,
        };
    }

    /** 获取用户最近 N 条反馈（供人格学习分析使用） */
    async getRecentFeedback(
        personalityId: string,
        limit = 20,
    ): Promise<PersonalityFeedbackEntity[]> {
        return this.feedbackRepo.find({
            where: { personalityId },
            order: { createdAt: 'DESC' },
            take: limit,
        });
    }

    private calcLikeRate(feedbacks: PersonalityFeedbackEntity[]): number {
        if (feedbacks.length === 0) return 0;
        const likes = feedbacks.filter((f) => f.feedbackType === 'like').length;
        return likes / feedbacks.length;
    }

    private determineTrend(
        recent: number,
        previous: number,
    ): 'improving' | 'declining' | 'stable' {
        const threshold = 0.05;
        if (recent - previous > threshold) return 'improving';
        if (previous - recent > threshold) return 'declining';
        return 'stable';
    }
}
