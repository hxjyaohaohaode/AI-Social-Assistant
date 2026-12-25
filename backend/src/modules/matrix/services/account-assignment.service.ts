import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { PlatformAccountEntity } from '../entities/platform-account.entity';
import { LLMRouterService } from '../../ai/services/llm-router.service';

/**
 * 内容画像输入（Task 18.3）。
 * 由前端发布配置页在用户点击"AI 推荐账号"时构造。
 */
export interface ContentProfile {
    /** 内容标题或主题 */
    title?: string;
    /** 内容类型（article/short_video/image 等） */
    contentType?: string;
    /** 内容标签数组 */
    tags?: string[];
    /** 内容正文摘要（前 200 字） */
    summary?: string;
    /** 期望发布的平台列表（可选，未指定则推荐所有平台） */
    targetPlatforms?: Array<'douyin' | 'xiaohongshu' | 'wechat_channel'>;
}

/**
 * 目标受众画像（Task 18.3）。
 */
export interface TargetAudience {
    /** 受众年龄段（如 18-25） */
    ageRange?: string;
    /** 受众性别偏好（all/male/female） */
    gender?: 'all' | 'male' | 'female';
    /** 受众兴趣标签 */
    interests?: string[];
    /** 期望覆盖地域 */
    regions?: string[];
}

/** 单个账号的推荐结果 */
export interface AccountRecommendation {
    accountId: string;
    platform: string;
    displayName: string;
    followerCount: number;
    healthScore: number;
    /** 匹配度评分（0-100） */
    matchScore: number;
    /** 匹配理由（自然语言） */
    reason: string;
}

/** 推荐结果 */
export interface AccountRecommendationResult {
    recommendations: AccountRecommendation[];
    totalAccountsScanned: number;
    generatedAt: string;
}

/**
 * AI 智能账号分配服务（Task 18.3）。
 *
 * 设计意图：
 *   1. 基于账号画像（粉丝数/活跃度/平台/历史表现）匹配内容。
 *   2. 调用 LLMRouterService 生成自然语言的匹配理由。
 *   3. 仅推荐 accountStatus=active 且 healthScore ≥ 60 的账号，避免推荐异常账号。
 *   4. 匹配度评分由本地规则计算（粉丝数权重 + 平台匹配 + 健康分），
 *      LLM 仅负责生成匹配理由，确保评分可解释、可复现。
 *
 * 信息时效：截至 2026-07-15
 */
@Injectable()
export class AccountAssignmentService {
    private readonly logger = new Logger(AccountAssignmentService.name);

    /** 健康分阈值：低于此值的账号不参与推荐 */
    private static readonly MIN_HEALTH_SCORE = 60;
    /** 单次推荐最大返回账号数 */
    private static readonly MAX_RECOMMENDATIONS = 10;

    constructor(
        @InjectRepository(PlatformAccountEntity)
        private readonly accountRepo: Repository<PlatformAccountEntity>,
        private readonly llmRouter: LLMRouterService,
    ) { }

    /**
     * 基于内容画像与目标受众推荐账号列表。
     */
    async recommendAccounts(
        contentProfile: ContentProfile,
        targetAudience?: TargetAudience,
    ): Promise<AccountRecommendationResult> {
        const candidates = await this.loadCandidates(contentProfile.targetPlatforms);
        if (candidates.length === 0) {
            return {
                recommendations: [],
                totalAccountsScanned: 0,
                generatedAt: new Date().toISOString(),
            };
        }

        const scored = candidates
            .map((a) => this.scoreAccount(a, contentProfile, targetAudience))
            .sort((a, b) => b.matchScore - a.matchScore)
            .slice(0, AccountAssignmentService.MAX_RECOMMENDATIONS);

        const recommendations = await this.enrichWithReasons(scored, contentProfile, targetAudience);

        return {
            recommendations,
            totalAccountsScanned: candidates.length,
            generatedAt: new Date().toISOString(),
        };
    }

    /**
     * 加载候选账号：仅 active 且 healthScore ≥ 阈值，按平台过滤。
     */
    private async loadCandidates(
        targetPlatforms?: Array<'douyin' | 'xiaohongshu' | 'wechat_channel'>,
    ): Promise<PlatformAccountEntity[]> {
        const where: Record<string, unknown> = {
            accountStatus: 'active',
        };
        if (targetPlatforms && targetPlatforms.length > 0) {
            where.platform = In(targetPlatforms);
        }
        const accounts = await this.accountRepo.find({ where });
        return accounts.filter((a) => a.healthScore >= AccountAssignmentService.MIN_HEALTH_SCORE);
    }

    /**
     * 计算账号匹配度（0-100）。
     *
     * 评分维度：
     *   - 粉丝数（30分）：粉丝越多覆盖越广，对数衰减避免大号垄断
     *   - 健康分（25分）：账号越健康越值得推荐
     *   - 平台匹配（20分）：内容类型与平台调性匹配
     *   - 最近同步新鲜度（15分）：近期活跃账号优先
     *   - 受众匹配（10分）：受众画像与账号平台重合度
     */
    private scoreAccount(
        account: PlatformAccountEntity,
        contentProfile: ContentProfile,
        targetAudience?: TargetAudience,
    ): { account: PlatformAccountEntity; matchScore: number } {
        let score = 0;
        // 粉丝数（对数衰减）
        const followers = account.followerCount || 0;
        score += Math.min(30, Math.log10(Math.max(followers, 10)) * 5);
        // 健康分
        score += (account.healthScore / 100) * 25;
        // 平台匹配
        score += this.scorePlatformMatch(account.platform, contentProfile.contentType) * 20;
        // 同步新鲜度
        if (account.lastSyncAt) {
            const days = (Date.now() - new Date(account.lastSyncAt).getTime()) / (1000 * 60 * 60 * 24);
            if (days < 1) score += 15;
            else if (days < 7) score += 10;
            else if (days < 30) score += 5;
        }
        // 受众匹配（简化：基于平台默认受众画像）
        if (targetAudience?.interests && targetAudience.interests.length > 0) {
            score += this.scoreAudienceMatch(account.platform, targetAudience) * 10;
        } else {
            score += 5; // 默认中性分
        }
        return {
            account,
            matchScore: Math.max(0, Math.min(100, Math.round(score))),
        };
    }

    /**
     * 平台与内容类型匹配评分（0-1）。
     * 设计意图：不同平台适合不同内容形式，避免在视频号发纯文字等错配。
     */
    private scorePlatformMatch(
        platform: PlatformAccountEntity['platform'],
        contentType?: string,
    ): number {
        if (!contentType) return 0.7;
        const type = contentType.toLowerCase();
        if (platform === 'douyin') {
            if (type.includes('video') || type.includes('short_video')) return 1.0;
            if (type.includes('image')) return 0.6;
            if (type.includes('article')) return 0.3;
        }
        if (platform === 'xiaohongshu') {
            if (type.includes('image') || type.includes('article')) return 1.0;
            if (type.includes('video')) return 0.8;
        }
        if (platform === 'wechat_channel') {
            if (type.includes('video')) return 1.0;
            if (type.includes('article')) return 0.7;
        }
        return 0.5;
    }

    /**
     * 受众匹配评分（0-1）。
     * 简化模型：根据平台的默认受众画像判断兴趣重合度。
     */
    private scoreAudienceMatch(
        platform: PlatformAccountEntity['platform'],
        targetAudience: TargetAudience,
    ): number {
        const platformInterests: Record<string, string[]> = {
            douyin: ['娱乐', '搞笑', '音乐', '舞蹈', '知识', '科技'],
            xiaohongshu: ['美妆', '时尚', '美食', '旅行', '生活方式', '母婴'],
            wechat_channel: ['资讯', '知识', '商业', '教育'],
        };
        const interests = platformInterests[platform] || [];
        const overlap = (targetAudience.interests || []).filter((i) =>
            interests.some((p) => p.includes(i) || i.includes(p)),
        ).length;
        const total = (targetAudience.interests || []).length || 1;
        return Math.min(1, overlap / total);
    }

    /**
     * 调用 LLM 为每个推荐账号生成匹配理由。
     *
     * 设计意图：
     *   - 评分由本地规则计算（可解释、可复现）
     *   - LLM 仅生成自然语言解释（不可复现但不影响业务决策）
     *   - LLM 调用失败时降级为模板化理由，不阻塞推荐流程
     */
    private async enrichWithReasons(
        scored: Array<{ account: PlatformAccountEntity; matchScore: number }>,
        contentProfile: ContentProfile,
        targetAudience?: TargetAudience,
    ): Promise<AccountRecommendation[]> {
        const prompt = this.buildReasonPrompt(scored, contentProfile, targetAudience);
        let llmReasons: Record<string, string> = {};
        try {
            const { content } = await this.llmRouter.chat(prompt, {
                tier: 'flash',
                maxTokens: 1024,
                temperature: 0.3,
            });
            llmReasons = this.parseReasonResponse(content);
        } catch (error) {
            this.logger.warn(`LLM 生成推荐理由失败，降级为模板: ${(error as Error).message}`);
        }

        return scored.map(({ account, matchScore }) => ({
            accountId: account.id,
            platform: account.platform,
            displayName:
                account.displayName || account.platformUsername || account.platformUserId || account.id,
            followerCount: account.followerCount || 0,
            healthScore: account.healthScore,
            matchScore,
            reason:
                llmReasons[account.id] ||
                this.buildTemplateReason(account, matchScore, contentProfile),
        }));
    }

    private buildReasonPrompt(
        scored: Array<{ account: PlatformAccountEntity; matchScore: number }>,
        contentProfile: ContentProfile,
        targetAudience?: TargetAudience,
    ): string {
        const accountList = scored
            .map(
                (s, i) =>
                    `${i + 1}. ID=${s.account.id} 平台=${s.account.platform} 粉丝=${s.account.followerCount || 0} 匹配分=${s.matchScore}`,
            )
            .join('\n');
        const audience = targetAudience
            ? `目标受众：年龄=${targetAudience.ageRange || '不限'} 性别=${targetAudience.gender || 'all'} 兴趣=${(targetAudience.interests || []).join(',')}`
            : '目标受众：不限';
        return `你是矩阵账号推荐专家。请为以下账号生成简短的匹配理由（每条不超过30字）。

内容画像：
- 标题：${contentProfile.title || '未指定'}
- 类型：${contentProfile.contentType || '未指定'}
- 标签：${(contentProfile.tags || []).join(',')}
- 摘要：${contentProfile.summary || '未指定'}

${audience}

候选账号：
${accountList}

请按以下JSON格式输出：
{"账号ID": "匹配理由", ...}
只输出JSON，不要其他内容。`;
    }

    private parseReasonResponse(content: string): Record<string, string> {
        try {
            const jsonStr = content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
            const parsed = JSON.parse(jsonStr);
            const result: Record<string, string> = {};
            for (const [key, value] of Object.entries(parsed)) {
                if (typeof value === 'string') result[key] = value;
            }
            return result;
        } catch {
            this.logger.warn('解析 LLM 推荐理由失败');
            return {};
        }
    }

    private buildTemplateReason(
        account: PlatformAccountEntity,
        matchScore: number,
        contentProfile: ContentProfile,
    ): string {
        const followers = account.followerCount || 0;
        const platformLabel =
            account.platform === 'douyin'
                ? '抖音'
                : account.platform === 'xiaohongshu'
                    ? '小红书'
                    : '视频号';
        if (matchScore >= 80) {
            return `${platformLabel}账号，粉丝${followers}，与内容「${contentProfile.title || '未指定'}」高度匹配`;
        }
        if (matchScore >= 60) {
            return `${platformLabel}账号，粉丝${followers}，与内容匹配度较好`;
        }
        return `${platformLabel}账号，粉丝${followers}，可作为补充分发渠道`;
    }
}
