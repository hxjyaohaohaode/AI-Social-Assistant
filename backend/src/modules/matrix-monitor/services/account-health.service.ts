import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, MoreThanOrEqual, In } from 'typeorm';
import { Cron } from '@nestjs/schedule';
import { AiGenerationService } from '../../ai-studio/services/ai-generation.service';
import { GenerateTextDto } from '../../ai-studio/dto/ai-generation.dto';
import { PlatformAccountEntity } from '../../matrix/entities/platform-account.entity';
import { PublishRecordEntity } from '../../publish/entities/publish-record.entity';
import { ContentStatEntity } from '../../content/entities/content-stat.entity';
import { ContentEntity } from '../../content/entities/content.entity';
import { AccountHealthEntity } from '../entities/account-health.entity';

/**
 * 账号健康度诊断服务（Task 2.2）。
 *
 * 设计意图：
 *   与 matrix/services/account-health.service.ts 解耦：
 *   - matrix 模块的 AccountHealthService 关注"凭证可用性"（Cookie/Token）
 *   - 本服务关注"业务健康度"，五个维度评分：
 *     1. 内容维度：发布频率/内容多样性
 *     2. 互动维度：平均播放/点赞率/评论率/分享率
 *     3. 增长维度：粉丝/互动增长趋势（基于历史健康度记录）
 *     4. 一致性维度：发布规律性（间隔标准差）
 *     5. 风险维度：基于互动率突降/异常检测推断降权风险
 *
 * AI 调用：
 *   - generateDiagnosisReport 调用 DeepSeek 生成自然语言诊断报告
 *   - 输入：五维度分数 + 历史数据摘要；输出：可读报告 + 改进建议
 *
 * 信息时效：截至 2026-07-18
 */
@Injectable()
export class AccountHealthService {
    private readonly logger = new Logger(AccountHealthService.name);

    /** 诊断时间窗口：最近 30 天的发布记录作为分析样本 */
    private static readonly DIAGNOSIS_WINDOW_DAYS = 30;
    /** 历史趋势查询：最近 N 条健康度记录 */
    private static readonly HISTORY_LIMIT = 30;

    constructor(
        @InjectRepository(AccountHealthEntity)
        private readonly healthRepo: Repository<AccountHealthEntity>,
        @InjectRepository(PlatformAccountEntity)
        private readonly accountRepo: Repository<PlatformAccountEntity>,
        @InjectRepository(PublishRecordEntity)
        private readonly publishRepo: Repository<PublishRecordEntity>,
        @InjectRepository(ContentStatEntity)
        private readonly statRepo: Repository<ContentStatEntity>,
        private readonly aiGenerationService: AiGenerationService,
    ) { }

    /**
     * 诊断账号健康度（Task 2.2：diagnoseAccount）。
     *
     * 流程：
     *   1. 拉取账号最近 30 天的发布记录
     *   2. 聚合各条内容的统计指标（播放/点赞/评论/分享）
     *   3. 计算 5 个维度分数（0-100）
     *   4. 综合分 = 加权平均（内容25% + 互动30% + 增长15% + 一致性15% + 风险15%）
     *   5. 调用 AI 生成诊断报告
     *   6. 持久化到 account_health_diagnoses 表
     */
    async diagnoseAccount(accountId: string): Promise<AccountHealthEntity> {
        const account = await this.findAccount(accountId);
        const publishRecords = await this.fetchRecentPublishRecords(accountId);
        const contentStats = await this.fetchContentStats(publishRecords);
        const previousHealth = await this.fetchPreviousHealth(accountId);

        const contentScore = await this.computeContentScore(publishRecords);
        const engagementScore = this.computeEngagementScore(contentStats);
        const growthScore = this.computeGrowthScore(contentStats, previousHealth);
        const consistencyScore = this.computeConsistencyScore(publishRecords);
        const riskScore = this.computeRiskScore(contentStats, previousHealth);

        const overallScore = Math.round(
            contentScore * 0.25 +
            engagementScore * 0.3 +
            growthScore * 0.15 +
            consistencyScore * 0.15 +
            riskScore * 0.15,
        );

        const diagnosisReport = await this.generateDiagnosisReport(accountId, {
            contentScore,
            engagementScore,
            growthScore,
            consistencyScore,
            riskScore,
            overallScore,
            publishCount: publishRecords.length,
            sampleStats: this.summarizeStats(contentStats),
        });

        const entity = this.healthRepo.create({
            accountId,
            overallScore,
            contentScore,
            engagementScore,
            growthScore,
            consistencyScore,
            riskScore,
            diagnosisReport,
            diagnosedAt: new Date(),
        });
        return this.healthRepo.save(entity);
    }

    /**
     * 生成 AI 诊断报告（Task 2.2：generateDiagnosisReport）。
     * 调用 DeepSeek 基于五维度分数输出自然语言报告 + 改进建议。
     */
    async generateDiagnosisReport(
        accountId: string,
        data: {
            contentScore: number;
            engagementScore: number;
            growthScore: number;
            consistencyScore: number;
            riskScore: number;
            overallScore: number;
            publishCount: number;
            sampleStats: Record<string, unknown>;
        },
    ): Promise<string> {
        const account = await this.findAccount(accountId);
        const prompt = `请基于以下账号健康度数据生成诊断报告：

账号：${account.displayName || account.platformUserId || accountId}（${account.platform}）
综合分：${data.overallScore}/100
内容维度：${data.contentScore}/100
互动维度：${data.engagementScore}/100
增长维度：${data.growthScore}/100
一致性维度：${data.consistencyScore}/100
风险维度：${data.riskScore}/100（分数越高越安全）

最近 30 天发布数：${data.publishCount}
样本统计：${JSON.stringify(data.sampleStats)}

请输出 JSON 格式：
{
  "summary": "整体评价（1-2 句话）",
  "strengths": ["优势1", "优势2"],
  "weaknesses": ["不足1", "不足2"],
  "action_plan": ["改进建议1", "改进建议2", "改进建议3"],
  "risk_warning": "风险提示（如有）"
}`;

        try {
            const dto = new GenerateTextDto();
            dto.prompt = prompt;
            dto.systemPrompt = '你是社交媒体账号诊断专家，输出严格 JSON，不要附加其他文字。';
            dto.temperature = 0.4;
            dto.maxTokens = 1024;
            const result = await this.aiGenerationService.generateText(
                dto,
                'system-account-health',
            );
            return result.content || '';
        } catch (error) {
            this.logger.error(
                `AI 诊断报告生成失败: ${(error as Error).message}`,
                (error as Error).stack,
            );
            // 失败时降级为简化报告，不阻塞诊断流程
            return JSON.stringify({
                summary: `综合分 ${data.overallScore}/100，AI 报告生成失败`,
                strengths: [],
                weaknesses: [],
                action_plan: [],
                risk_warning: (error as Error).message,
            });
        }
    }

    /** 查询历史健康度趋势（Task 2.2：getHealthHistory） */
    async getHealthHistory(
        accountId: string,
    ): Promise<AccountHealthEntity[]> {
        return this.healthRepo.find({
            where: { accountId },
            order: { diagnosedAt: 'DESC' },
            take: AccountHealthService.HISTORY_LIMIT,
        });
    }

    /** 获取账号最新一次诊断结果（无则返回 null） */
    async getLatestHealth(accountId: string): Promise<AccountHealthEntity | null> {
        return this.healthRepo.findOne({
            where: { accountId },
            order: { diagnosedAt: 'DESC' },
        });
    }

    /**
     * 批量诊断（Task 2.2：batchDiagnose）。
     * 用于手动触发多个账号批量诊断。
     */
    async batchDiagnose(
        accountIds: string[],
    ): Promise<{ success: string[]; failed: Array<{ id: string; error: string }> }> {
        const success: string[] = [];
        const failed: Array<{ id: string; error: string }> = [];
        for (const id of accountIds) {
            try {
                await this.diagnoseAccount(id);
                success.push(id);
            } catch (error) {
                this.logger.warn(`账号 ${id} 诊断失败: ${(error as Error).message}`);
                failed.push({ id, error: (error as Error).message });
            }
        }
        this.logger.log(
            `批量诊断完成：成功 ${success.length}/${accountIds.length}，失败 ${failed.length}`,
        );
        return { success, failed };
    }

    /**
     * 定时任务：每天 8:00 自动诊断所有 active 账号（Task 2.2 要求 @Cron('0 8 * * *')）。
     *
     * 设计意图：
     *   - 选择凌晨 8 点避免与平台 API 高峰期冲突
     *   - 仅诊断 active 账号，避免无效计算
     *   - 失败的账号跳过，不影响其他账号
     */
    @Cron('0 8 * * *')
    async dailyAutoDiagnose(): Promise<void> {
        try {
            const accounts = await this.accountRepo.find({
                where: { accountStatus: 'active' as PlatformAccountEntity['accountStatus'] },
            });
            if (accounts.length === 0) {
                this.logger.log('每日自动诊断：无 active 账号');
                return;
            }
            this.logger.log(
                `每日自动诊断开始：共 ${accounts.length} 个账号`,
            );
            const ids = accounts.map((a) => a.id);
            const result = await this.batchDiagnose(ids);
            this.logger.log(
                `每日自动诊断完成：成功 ${result.success.length}，失败 ${result.failed.length}`,
            );
        } catch (error) {
            this.logger.error(
                `每日自动诊断任务异常: ${(error as Error).message}`,
                (error as Error).stack,
            );
        }
    }

    // ============ 私有：维度评分方法 ============

    /**
     * 内容维度评分（0-100）。
     * - 发布频率：30天内 >=15 条得满分，少于 5 条扣分严重
     * - 内容多样性：标题去重率（唯一率越高越多样）
     */
    private async computeContentScore(records: PublishRecordEntity[]): Promise<number> {
        if (records.length === 0) return 0;
        const frequencyScore = Math.min(100, (records.length / 15) * 100);
        // 2026-08-22 幽灵列清理：content 关系已移除，标题按 contentId 批量查询
        // （旧实现因关系列从未写入，titles 恒为空、多样性分恒为默认 50）
        const contentIds = [...new Set(records.map((r) => r.contentId))];
        const contents = contentIds.length
            ? await this.publishRepo.manager.find(ContentEntity, { where: { id: In(contentIds) }, select: ['id', 'title'] })
            : [];
        const titleById = new Map(contents.map((c: ContentEntity) => [c.id, c.title]));
        const titles = records.map((r) => titleById.get(r.contentId) || '').filter(Boolean);
        const uniqueTitles = new Set(titles).size;
        const diversityScore = titles.length > 0 ? (uniqueTitles / titles.length) * 100 : 50;
        return Math.round(frequencyScore * 0.6 + diversityScore * 0.4);
    }

    /**
     * 互动维度评分（0-100）。
     * - 平均播放量：>10000 满分，<100 扣分严重
     * - 互动率（点赞+评论+分享）/播放：>5% 满分，<1% 扣分
     */
    private computeEngagementScore(stats: ContentStatEntity[]): number {
        if (stats.length === 0) return 0;
        const avgViews = stats.reduce((s, x) => s + (x.views || 0), 0) / stats.length;
        const avgInteractions = stats.reduce(
            (s, x) => s + (x.likes || 0) + (x.comments || 0) + (x.shares || 0),
            0,
        ) / stats.length;
        const engagementRate = avgViews > 0 ? avgInteractions / avgViews : 0;

        const viewScore = Math.min(100, (avgViews / 10000) * 100);
        const rateScore = Math.min(100, (engagementRate / 0.05) * 100);
        return Math.round(viewScore * 0.5 + rateScore * 0.5);
    }

    /**
     * 增长维度评分（0-100）。
     * - 与上次诊断的 overallScore 对比：上升加分，下降扣分
     * - 无历史数据时给中性 50 分
     */
    private computeGrowthScore(
        stats: ContentStatEntity[],
        previous: AccountHealthEntity | null,
    ): number {
        if (!previous) return 50; // 无历史数据，中性评分
        // 当前平均互动 vs 上次的近似对比（简化为时间序列均值）
        if (stats.length === 0) return Math.max(0, previous.overallScore - 10);
        const currentAvg = stats.reduce((s, x) => s + (x.views || 0), 0) / stats.length;
        // 简化：基于上次得分做正负 20 的偏移
        if (currentAvg > 5000) return Math.min(100, previous.overallScore + 10);
        if (currentAvg > 1000) return previous.overallScore;
        return Math.max(0, previous.overallScore - 20);
    }

    /**
     * 一致性维度评分（0-100）。
     * - 发布间隔标准差：标准差越小，规律性越强，分数越高
     * - 间隔过短（<1天）或过长（>7天）的极端值会扣分
     */
    private computeConsistencyScore(records: PublishRecordEntity[]): number {
        if (records.length < 2) return records.length === 1 ? 50 : 0;
        const sorted = [...records]
            .filter((r) => r.publishedAt)
            .sort((a, b) => (a.publishedAt?.getTime() || 0) - (b.publishedAt?.getTime() || 0));
        if (sorted.length < 2) return 50;
        const intervals: number[] = [];
        for (let i = 1; i < sorted.length; i++) {
            const prev = sorted[i - 1].publishedAt?.getTime() || 0;
            const curr = sorted[i].publishedAt?.getTime() || 0;
            intervals.push((curr - prev) / (1000 * 60 * 60)); // 小时
        }
        const mean = intervals.reduce((s, x) => s + x, 0) / intervals.length;
        const variance =
            intervals.reduce((s, x) => s + Math.pow(x - mean, 2), 0) / intervals.length;
        const stdDev = Math.sqrt(variance);
        // 标准差越小越规律：stdDev < 6h 满分，>48h 扣分严重
        const consistencyScore = Math.max(0, Math.min(100, 100 - (stdDev / 48) * 100));
        // 平均间隔过短或过长都扣分
        const intervalPenalty =
            mean < 6 ? -10 : mean > 168 ? -10 : 0;
        return Math.max(0, Math.min(100, Math.round(consistencyScore + intervalPenalty)));
    }

    /**
     * 风险维度评分（0-100，越高越安全）。
     * - 互动率突降：与上次诊断对比，下降幅度大扣分
     * - 极低互动：均值 <10 也扣分（可能被限流）
     * - 无历史数据：中性 70 分（未发现明显风险）
     */
    private computeRiskScore(
        stats: ContentStatEntity[],
        previous: AccountHealthEntity | null,
    ): number {
        let score = 80; // 基础分
        if (stats.length === 0) return 50;
        const avgViews = stats.reduce((s, x) => s + (x.views || 0), 0) / stats.length;
        if (avgViews < 100) score -= 30; // 极低播放暗示限流
        else if (avgViews < 500) score -= 15;

        // 历史对比：若上次互动率明显高于当前，扣分
        if (previous) {
            const prevScore = previous.engagementScore;
            const currentScore = this.computeEngagementScore(stats);
            if (currentScore < prevScore - 20) score -= 20;
        }
        return Math.max(0, Math.min(100, score));
    }

    // ============ 私有：数据获取方法 ============

    private async findAccount(accountId: string): Promise<PlatformAccountEntity> {
        const account = await this.accountRepo.findOne({ where: { id: accountId } });
        if (!account) {
            throw new NotFoundException(`账号 ${accountId} 不存在`);
        }
        return account;
    }

    /** 拉取账号最近 30 天的发布记录 */
    private async fetchRecentPublishRecords(
        accountId: string,
    ): Promise<PublishRecordEntity[]> {
        const since = new Date(
            Date.now() - AccountHealthService.DIAGNOSIS_WINDOW_DAYS * 24 * 60 * 60 * 1000,
        );
        return this.publishRepo.find({
            where: {
                accountId,
                publishedAt: MoreThanOrEqual(since),
                status: 'published' as PublishRecordEntity['status'],
            },
            order: { publishedAt: 'DESC' },
            take: 100,
        });
    }

    /** 根据 publishRecords 获取对应的 content stats */
    private async fetchContentStats(
        records: PublishRecordEntity[],
    ): Promise<ContentStatEntity[]> {
        if (records.length === 0) return [];
        const contentIds = records
            .map((r) => r.contentId)
            .filter((id): id is string => Boolean(id));
        if (contentIds.length === 0) return [];
        return this.statRepo
            .createQueryBuilder('s')
            .where('s.content_id IN (:...ids)', { ids: contentIds })
            .getMany();
    }

    /** 获取上次诊断记录（用于增长维度对比） */
    private async fetchPreviousHealth(
        accountId: string,
    ): Promise<AccountHealthEntity | null> {
        return this.healthRepo.findOne({
            where: { accountId },
            order: { diagnosedAt: 'DESC' },
        });
    }

    /** 摘要统计（用于 AI 报告 prompt） */
    private summarizeStats(stats: ContentStatEntity[]): Record<string, unknown> {
        if (stats.length === 0) return { count: 0 };
        const totalViews = stats.reduce((s, x) => s + (x.views || 0), 0);
        const totalLikes = stats.reduce((s, x) => s + (x.likes || 0), 0);
        const totalComments = stats.reduce((s, x) => s + (x.comments || 0), 0);
        const totalShares = stats.reduce((s, x) => s + (x.shares || 0), 0);
        return {
            count: stats.length,
            avgViews: Math.round(totalViews / stats.length),
            avgLikes: Math.round(totalLikes / stats.length),
            avgComments: Math.round(totalComments / stats.length),
            avgShares: Math.round(totalShares / stats.length),
            engagementRate: totalViews > 0 ? Number(((totalLikes + totalComments + totalShares) / totalViews * 100).toFixed(2)) : 0,
        };
    }
}
