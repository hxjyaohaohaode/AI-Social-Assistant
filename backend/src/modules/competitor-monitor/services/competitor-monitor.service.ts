import {
    Injectable,
    Logger,
    NotFoundException,
    BadRequestException,
    ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, ILike } from 'typeorm';
import { PlatformAdapterFactory } from '../../platform-adapter/services/platform-adapter.factory';
import { PlatformAccountService } from '../../platform-adapter/services/platform-account.service';
import { SecurityService } from '../../matrix/services/security.service';
import { AiGenerationService } from '../../ai-studio/services/ai-generation.service';
import { GenerateTextDto } from '../../ai-studio/dto/ai-generation.dto';
import { CompetitorAccountEntity } from '../entities/competitor-account.entity';
import { CompetitorContentEntity } from '../entities/competitor-content.entity';
import { CompetitorAnalysisEntity } from '../entities/competitor-analysis.entity';
import type { CompetitorAnalysisType } from '../entities/competitor-analysis.entity';
import type {
    CompetitorPlatform,
    CompetitorStatus,
} from '../entities/competitor-account.entity';
import type { ListCompetitorsQueryDto } from '../dto/competitor.dto';

/**
 * 竞品监测核心服务（Task 1.5）。
 *
 * 设计意图：
 *   1. 通过 PlatformAdapter 的 searchVideos 搜索竞品公开内容（需本平台 OAuth 账号凭证）
 *   2. 调用 AiGenerationService.generateText() 触发 DeepSeek 分析（含历史记录与成本计量）
 *   3. 抓取与解耦：crawlCompetitorData 仅负责数据采集，analyzeContentStrategy 仅负责 AI 分析
 *   4. UPSERT 策略：通过 (competitorAccountId, platformContentId) 复合唯一索引实现去重更新
 *
 * 外部依赖说明：
 *   - PlatformAdapterFactory.getAdapter(platform).searchVideos?: 抖音/小红书搜索接口（部分实现）
 *   - PlatformAccountService: 用于查找本平台可用的 OAuth 账号凭证（作为搜索 API 的调用方）
 *   - AiGenerationService: DeepSeek 调用统一入口，封装历史记录与错误处理
 *
 * 信息时效：截至 2026-07-18
 */
@Injectable()
export class CompetitorMonitorService {
    private readonly logger = new Logger(CompetitorMonitorService.name);

    /** 单次抓取最多入库的内容条数，避免单次同步膨胀 */
    private static readonly MAX_CRAWL_PER_RUN = 50;

    constructor(
        @InjectRepository(CompetitorAccountEntity)
        private readonly accountRepo: Repository<CompetitorAccountEntity>,
        @InjectRepository(CompetitorContentEntity)
        private readonly contentRepo: Repository<CompetitorContentEntity>,
        @InjectRepository(CompetitorAnalysisEntity)
        private readonly analysisRepo: Repository<CompetitorAnalysisEntity>,
        private readonly adapterFactory: PlatformAdapterFactory,
        private readonly platformAccountService: PlatformAccountService,
        private readonly securityService: SecurityService,
        private readonly aiGenerationService: AiGenerationService,
    ) { }

    // ============ 竞品账号 CRUD ============

    /** 添加竞品账号（Task 1.5：addCompetitor） */
    async addCompetitor(
        platform: CompetitorPlatform,
        accountId: string,
        addedBy: string,
        extra?: { nickname?: string; avatar?: string },
    ): Promise<CompetitorAccountEntity> {
        // 复合唯一索引兜底：业务层先查重，给出友好错误
        const exists = await this.accountRepo.findOne({
            where: { platform, accountId },
            withDeleted: true,
        });
        if (exists) {
            if (exists.deletedAt) {
                // 软删除恢复：避免唯一索引冲突
                await this.accountRepo.restore(exists.id);
                return this.accountRepo.findOneOrFail({ where: { id: exists.id } });
            }
            throw new BadRequestException(`竞品已存在: ${platform}/${accountId}`);
        }

        const entity = this.accountRepo.create({
            platform,
            accountId,
            nickname: extra?.nickname,
            avatar: extra?.avatar,
            addedBy,
            status: 'active',
        });
        return this.accountRepo.save(entity);
    }

    /** 移除竞品账号（软删除，可恢复；2026-08-23 IDOR 修复：addedBy 归属校验） */
    async removeCompetitor(id: string, actor?: { id: string; roleCodes?: string[] }): Promise<void> {
        const account = await this.findAccountById(id, actor);
        await this.accountRepo.softRemove(account);
    }

    /** 列表查询：支持平台/状态/关键词筛选 + 分页（2026-08-23：非 super_admin 仅见本人添加的竞品） */
    async listCompetitors(
        query: ListCompetitorsQueryDto,
        actor?: { id: string; roleCodes?: string[] },
    ): Promise<{ items: CompetitorAccountEntity[]; total: number }> {
        const page = query.page ?? 1;
        const pageSize = query.pageSize ?? 20;
        const where: Record<string, unknown> = {};
        if (actor && !actor.roleCodes?.includes('super_admin')) {
            where.addedBy = actor.id;
        }
        if (query.platform) where.platform = query.platform;
        if (query.status) where.status = query.status;
        if (query.keyword) {
            where.nickname = ILike(`%${query.keyword}%`);
        }
        const [items, total] = await this.accountRepo.findAndCount({
            where,
            order: { createdAt: 'DESC' },
            skip: (page - 1) * pageSize,
            take: pageSize,
        });
        return { items, total };
    }

    // ============ 数据抓取 ============

    /**
     * 抓取竞品最新数据（Task 1.5：crawlCompetitorData）。
     *
     * 实现策略：
     *   - 通过 PlatformAccountService 找到本平台一个可用 OAuth 账号作为凭证
     *   - 调用 PlatformAdapter.searchVideos? 搜索竞品昵称 → 获取其视频列表与统计
     *   - UPSERT 到 competitor_contents 表，更新 competitor_accounts 的快照字段
     *
     * 注意：searchVideos 在 PlatformAdapter 中是可选方法，部分平台未实现时
     *       会抛出 BadRequestException，由 Controller 转换为 422 错误。
     */
    async crawlCompetitorData(
        competitorId: string,
        actor?: { id: string; roleCodes?: string[] },
    ): Promise<{ crawledCount: number; accountUpdated: boolean }> {
        const competitor = await this.findAccountById(competitorId, actor);
        if (!competitor.nickname) {
            throw new BadRequestException(
                `竞品 ${competitorId} 缺少 nickname，无法通过搜索接口抓取`,
            );
        }

        const adapter = this.adapterFactory.get(competitor.platform);
        if (!adapter.searchVideos) {
            throw new BadRequestException(
                `平台 ${competitor.platform} 适配器未实现 searchVideos，无法抓取竞品`,
            );
        }

        // 找一个本平台可用的 OAuth 账号作为凭证（搜索 API 调用方）
        const credentialAccount = await this.findCredentialAccount(competitor.platform);
        if (!credentialAccount.accessToken) {
            throw new BadRequestException(
                `平台 ${competitor.platform} 无可用 OAuth 账号，请先在矩阵管理中绑定`,
            );
        }

        let searchResult: { list: Record<string, unknown>[]; hasMore: boolean };
        try {
            searchResult = await adapter.searchVideos({
                keyword: competitor.nickname,
                count: CompetitorMonitorService.MAX_CRAWL_PER_RUN,
                accessToken: credentialAccount.accessToken,
            });
        } catch (error) {
            this.logger.error(
                `抓取竞品 ${competitor.nickname} 失败: ${(error as Error).message}`,
            );
            throw error;
        }

        // 过滤：只保留属于该竞品作者的内容（搜索结果可能含同名账号）
        const filtered = searchResult.list.filter((item) => {
            const author = item.author as Record<string, unknown> | undefined;
            if (!author) return false;
            // 兼容 author.uid / author.open_id / author.id 三种字段
            const authorId =
                (author.uid as string) ||
                (author.open_id as string) ||
                (author.id as string);
            return authorId === competitor.accountId || authorId === undefined;
        });

        let crawledCount = 0;
        for (const item of filtered) {
            const saved = await this.upsertContent(competitor.id, item);
            if (saved) crawledCount++;
        }

        // 更新竞品账号快照字段（粉丝数/视频数/点赞数）
        const accountUpdated = await this.updateAccountSnapshot(competitor, filtered);

        this.logger.log(
            `竞品 ${competitor.nickname} 抓取完成: 入库 ${crawledCount} 条，账号快照更新=${accountUpdated}`,
        );
        return { crawledCount, accountUpdated };
    }

    // ============ AI 分析 ============

    /**
     * 分析内容策略（Task 1.5：analyzeContentStrategy）。
     * 调用 DeepSeek 对竞品最近 N 条内容做结构化策略分析。
     */
    async analyzeContentStrategy(
        competitorId: string,
        actor?: { id: string; roleCodes?: string[] },
    ): Promise<CompetitorAnalysisEntity> {
        const competitor = await this.findAccountById(competitorId, actor);
        const recentContents = await this.contentRepo.find({
            where: { competitorAccountId: competitor.id },
            order: { publishTime: 'DESC' },
            take: 20,
        });

        if (recentContents.length === 0) {
            throw new BadRequestException(
                `竞品 ${competitor.nickname} 暂无内容数据，请先调用抓取接口`,
            );
        }

        const prompt = this.buildStrategyPrompt(competitor, recentContents);
        const resultText = await this.callDeepSeek(
            prompt,
            '你是内容营销策略分析师，从内容矩阵、节奏、题材、互动、转化五个维度输出 JSON。',
        );

        const reportData = this.safeParseJson(resultText, { raw: resultText });
        return this.analysisRepo.save(
            this.analysisRepo.create({
                competitorAccountId: competitor.id,
                analysisType: 'strategy_reverse',
                reportData,
                generatedAt: new Date(),
            }),
        );
    }

    /**
     * 策略反推（Task 1.5：reverseEngineerStrategy）。
     * 深度分析竞品爆款规律，输出可复用的创作模板。
     */
    async reverseEngineerStrategy(
        competitorId: string,
        actor?: { id: string; roleCodes?: string[] },
    ): Promise<CompetitorAnalysisEntity> {
        const competitor = await this.findAccountById(competitorId, actor);
        // 选取 Top10 爆款（按播放量降序）
        const topContents = await this.contentRepo.find({
            where: { competitorAccountId: competitor.id },
            order: { playCount: 'DESC' },
            take: 10,
        });

        if (topContents.length === 0) {
            throw new BadRequestException(
                `竞品 ${competitor.nickname} 暂无内容数据，无法反推策略`,
            );
        }

        const prompt = this.buildReversePrompt(competitor, topContents);
        const resultText = await this.callDeepSeek(
            prompt,
            '你是爆款反推工程师，提炼可复用的标题钩子、节奏模板、情绪曲线、视觉风格。',
        );

        const reportData = this.safeParseJson(resultText, { raw: resultText });
        return this.analysisRepo.save(
            this.analysisRepo.create({
                competitorAccountId: competitor.id,
                analysisType: 'content_stats',
                reportData,
                generatedAt: new Date(),
            }),
        );
    }

    /**
     * 生成分析报告（Task 1.5：generateReport）。
     * 根据 type 路由到对应分析方法，并持久化。
     * 2026-08-23 IDOR 修复：actor 归属校验透传到 findAccountById。
     */
    async generateReport(
        competitorId: string,
        type: CompetitorAnalysisType,
        actor?: { id: string; roleCodes?: string[] },
    ): Promise<CompetitorAnalysisEntity> {
        switch (type) {
            case 'strategy_reverse':
                return this.analyzeContentStrategy(competitorId, actor);
            case 'content_stats':
                return this.reverseEngineerStrategy(competitorId, actor);
            case 'trend':
                return this.generateTrendReport(competitorId, actor);
            default:
                throw new BadRequestException(`不支持的分析类型: ${type}`);
        }
    }

    /** 获取某竞品的分析报告列表（2026-08-23：先校验竞品归属） */
    async listAnalyses(
        competitorId: string,
        type?: CompetitorAnalysisType,
        actor?: { id: string; roleCodes?: string[] },
    ): Promise<{ items: CompetitorAnalysisEntity[]; total: number }> {
        await this.findAccountById(competitorId, actor);
        const where: Record<string, unknown> = { competitorAccountId: competitorId };
        if (type) where.analysisType = type;
        const [items, total] = await this.analysisRepo.findAndCount({
            where,
            order: { generatedAt: 'DESC' },
            take: 50,
        });
        return { items, total };
    }

    // ============ 私有工具方法 ============

    /**
     * 调用 DeepSeek 生成文本（封装 AiGenerationService，统一错误处理与日志）。
     */
    private async callDeepSeek(
        prompt: string,
        systemPrompt: string,
    ): Promise<string> {
        try {
            const dto = new GenerateTextDto();
            dto.prompt = prompt;
            dto.systemPrompt = systemPrompt;
            dto.temperature = 0.4;
            dto.maxTokens = 4096;
            // userId 留空串：竞品分析是系统级调用，不属于特定用户
            // AiGenerationService 内部会写入 ai_generation_history，userId 字段允许空
            const result = await this.aiGenerationService.generateText(dto, 'system-competitor-monitor');
            if (!result.content) {
                throw new Error('DeepSeek 返回空内容');
            }
            return result.content;
        } catch (error) {
            this.logger.error(
                `DeepSeek 调用失败: ${(error as Error).message}`,
                (error as Error).stack,
            );
            throw error;
        }
    }

    /** UPSERT 单条内容：基于 (competitorAccountId, platformContentId) 唯一索引 */
    private async upsertContent(
        competitorAccountId: string,
        raw: Record<string, unknown>,
    ): Promise<boolean> {
        const platformContentId =
            (raw.item_id as string) ||
            (raw.video_id as string) ||
            (raw.note_id as string);
        if (!platformContentId) return false;

        const statistics = (raw.statistics as Record<string, unknown>) || {};
        const author = (raw.author as Record<string, unknown>) || {};
        const video = (raw.video as Record<string, unknown>) || {};

        const existing = await this.contentRepo.findOne({
            where: { competitorAccountId, platformContentId },
        });

        const now = new Date();
        const publishTimeRaw = raw.create_time as number | undefined;
        // 实体字段 publishTime 类型为 Date | undefined（非 Date | null），保持一致
        const publishTime = publishTimeRaw
            ? new Date(publishTimeRaw * 1000)
            : undefined;

        const data: Partial<CompetitorContentEntity> = {
            title: (raw.title as string) || '',
            description: (raw.desc as string) || '',
            coverUrl: this.extractCoverUrl(video, raw),
            videoUrl: this.extractVideoUrl(video),
            publishTime,
            playCount: this.toNumber(statistics.play_count) || this.toNumber(raw.play_count) || 0,
            likeCount: this.toNumber(statistics.digg_count) || this.toNumber(raw.digg_count) || 0,
            commentCount: this.toNumber(statistics.comment_count) || 0,
            shareCount: this.toNumber(statistics.share_count) || 0,
            collectCount: this.toNumber(statistics.collect_count) || 0,
            crawledAt: now,
        };

        if (existing) {
            await this.contentRepo.update(existing.id, data);
            return true;
        }
        await this.contentRepo.save(
            this.contentRepo.create({
                ...data,
                competitorAccountId,
                platformContentId,
            }),
        );
        return true;
    }

    /** 更新竞品账号的粉丝/视频/点赞快照（基于搜索结果聚合） */
    private async updateAccountSnapshot(
        competitor: CompetitorAccountEntity,
        items: Record<string, unknown>[],
    ): Promise<boolean> {
        if (items.length === 0) return false;
        let totalLikes = 0;
        for (const item of items) {
            const stat = (item.statistics as Record<string, unknown>) || {};
            totalLikes += this.toNumber(stat.digg_count) || 0;
        }
        // 搜索接口不直接返回粉丝数，仅在 noteCount 与 likeCount 上做近似聚合
        await this.accountRepo.update(competitor.id, {
            noteCount: items.length,
            likeCount: totalLikes,
        });
        return true;
    }

    /** 查找本平台可用的 OAuth 账号作为搜索 API 凭证（解密后返回明文 token） */
    private async findCredentialAccount(
        platform: CompetitorPlatform,
    ): Promise<{ accessToken: string; openId?: string }> {
        // listAccounts 已脱敏（移除 accessToken），需通过 getAccountWithCredentials 取加密 token
        const { items } = await this.platformAccountService.listAccounts({
            platform,
            status: 'active',
        });
        const usable = items.find((a) => a.hasAccessToken);
        if (!usable) {
            throw new BadRequestException(
                `平台 ${platform} 无可用 OAuth 账号，请先在矩阵管理中绑定`,
            );
        }
        const accountWithCreds = await this.platformAccountService.getAccountWithCredentials(usable.id);
        if (!accountWithCreds.accessToken) {
            throw new BadRequestException(`账号 ${usable.id} 凭证缺失`);
        }
        try {
            const accessToken = this.securityService.decrypt(accountWithCreds.accessToken);
            return {
                accessToken,
                openId: accountWithCreds.platformUserId || undefined,
            };
        } catch (error) {
            this.logger.error(`解密账号 ${usable.id} 凭证失败: ${(error as Error).message}`);
            throw new BadRequestException('账号凭证解密失败，请检查 ENCRYPTION_KEY 配置');
        }
    }

    /** 构建策略分析 prompt */
    private buildStrategyPrompt(
        competitor: CompetitorAccountEntity,
        contents: CompetitorContentEntity[],
    ): string {
        const sample = contents
            .map(
                (c, i) =>
                    `${i + 1}. 标题: ${c.title || '(无)'} | 播放: ${c.playCount} | 点赞: ${c.likeCount} | 评论: ${c.commentCount} | 发布: ${c.publishTime?.toISOString() || ''}`,
            )
            .join('\n');
        return `请分析以下${competitor.platform}平台竞品「${competitor.nickname}」的内容策略：

最近 ${contents.length} 条内容：
${sample}

输出 JSON 格式：
{
  "content_matrix": "内容矩阵分析（题材分布）",
  "publishing_rhythm": "发布节奏分析（频率/时段）",
  "topic_preference": "题材偏好与受众画像",
  "interaction_strategy": "互动策略（标题钩子/封面风格/CTA）",
  "conversion_path": "转化路径推断",
  "strengths": ["优势1", "优势2"],
  "weaknesses": ["不足1", "不足2"],
  "actionable_recommendations": ["可借鉴策略1", "可借鉴策略2"]
}`;
    }

    /** 构建爆款反推 prompt */
    private buildReversePrompt(
        competitor: CompetitorAccountEntity,
        contents: CompetitorContentEntity[],
    ): string {
        const sample = contents
            .map(
                (c, i) =>
                    `${i + 1}. 标题: ${c.title || '(无)'} | 播放: ${c.playCount} | 点赞率: ${(c.playCount > 0 ? (c.likeCount / c.playCount * 100).toFixed(2) : 0)}%`,
            )
            .join('\n');
        return `请反推以下${competitor.platform}平台竞品「${competitor.nickname}」的爆款规律，基于其 Top${contents.length} 视频：

${sample}

输出 JSON 格式：
{
  "hook_templates": ["可复用标题钩子1", "钩子2"],
  "rhythm_template": "节奏模板描述",
  "emotion_curve": "情绪曲线分析",
  "visual_style": "视觉风格提炼",
  "replicable_skeleton": "可复用结构骨架",
  "differentiation_points": ["差异化要点1", "要点2"]
}`;
    }

    /** 生成趋势预测报告 */
    private async generateTrendReport(
        competitorId: string,
        actor?: { id: string; roleCodes?: string[] },
    ): Promise<CompetitorAnalysisEntity> {
        const competitor = await this.findAccountById(competitorId, actor);
        const contents = await this.contentRepo.find({
            where: { competitorAccountId: competitor.id },
            order: { publishTime: 'ASC' },
            take: 50,
        });

        if (contents.length === 0) {
            throw new BadRequestException(
                `竞品 ${competitor.nickname} 暂无内容数据`,
            );
        }

        // 简单趋势统计：按发布时间分组计算平均播放量
        const trendData = this.computeTrendStats(contents);
        const prompt = `基于以下趋势数据，预测竞品「${competitor.nickname}」未来 7 天的内容表现：

${JSON.stringify(trendData, null, 2)}

输出 JSON：{ "predicted_plays": number, "growth_rate": number, "key_factors": string[], "risk_signals": string[] }`;

        const resultText = await this.callDeepSeek(
            prompt,
            '你是数据趋势分析师，基于历史数据做合理预测。',
        );
        const reportData = this.safeParseJson(resultText, { raw: resultText, trend: trendData });

        return this.analysisRepo.save(
            this.analysisRepo.create({
                competitorAccountId: competitor.id,
                analysisType: 'trend',
                reportData,
                generatedAt: new Date(),
            }),
        );
    }

    /** 计算简单趋势统计（按周聚合） */
    private computeTrendStats(
        contents: CompetitorContentEntity[],
    ): Record<string, unknown> {
        if (contents.length === 0) return {};
        const buckets = new Map<string, { count: number; totalPlays: number }>();
        for (const c of contents) {
            if (!c.publishTime) continue;
            const key = c.publishTime.toISOString().slice(0, 10);
            const bucket = buckets.get(key) || { count: 0, totalPlays: 0 };
            bucket.count++;
            bucket.totalPlays += c.playCount;
            buckets.set(key, bucket);
        }
        const sorted = Array.from(buckets.entries())
            .sort(([a], [b]) => a.localeCompare(b))
            .slice(-14)
            .map(([date, v]) => ({ date, count: v.count, avgPlays: Math.round(v.totalPlays / v.count) }));
        return { dailyBuckets: sorted, totalContents: contents.length };
    }

    /**
     * 按 id 查询竞品账号（2026-08-23 IDOR 修复：CompetitorAccountEntity.addedBy 归属校验，
     * super_admin（roleCodes）旁路，非 owner 一律 ForbiddenException）
     */
    private async findAccountById(
        id: string,
        actor?: { id: string; roleCodes?: string[] },
    ): Promise<CompetitorAccountEntity> {
        const account = await this.accountRepo.findOne({ where: { id } });
        if (!account) {
            throw new NotFoundException(`竞品账号 ${id} 不存在`);
        }
        if (actor && !actor.roleCodes?.includes('super_admin') && account.addedBy !== actor.id) {
            throw new ForbiddenException('无权操作他人的竞品账号');
        }
        return account;
    }

    private safeParseJson(
        text: string,
        fallback: Record<string, unknown>,
    ): Record<string, unknown> {
        try {
            // 兼容 DeepSeek 输出可能包含 ```json 围栏
            const cleaned = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
            return JSON.parse(cleaned) as Record<string, unknown>;
        } catch {
            return fallback;
        }
    }

    private extractCoverUrl(
        video: Record<string, unknown>,
        raw: Record<string, unknown>,
    ): string {
        const cover = video.cover as Record<string, unknown> | undefined;
        if (cover) {
            const urls = cover.url_list as string[] | undefined;
            if (urls && urls.length > 0) return urls[0];
        }
        return (raw.cover_url as string) || '';
    }

    private extractVideoUrl(video: Record<string, unknown>): string {
        const playUrl = video.play_addr as Record<string, unknown> | undefined;
        if (playUrl) {
            const urls = playUrl.url_list as string[] | undefined;
            if (urls && urls.length > 0) return urls[0];
        }
        return '';
    }

    private toNumber(v: unknown): number | undefined {
        if (v === undefined || v === null) return undefined;
        const n = Number(v);
        return Number.isFinite(n) ? n : undefined;
    }
}
