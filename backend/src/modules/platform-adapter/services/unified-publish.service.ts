import { Injectable, Logger, BadRequestException, NotFoundException, UnauthorizedException, ForbiddenException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LLMRouterService } from '../../ai/services/llm-router.service';
import { ContentService } from '../../content/content.service';
import { PublishRecordEntity } from '../../publish/entities/publish-record.entity';
import { AuditLogEntity } from '../../../common/entities/audit-log.entity';
import { SecurityService } from '../../matrix/services/security.service';
import { PlatformAdapterFactory } from './platform-adapter.factory';
import { PlatformAccountService } from './platform-account.service';
import {
    PublishContentInput,
    PublishAccountContext,
    PublishResult,
    PlatformContentAnalytics,
} from '../interfaces/platform-adapter.interface';
import { randomUUID } from 'crypto';

/** 统一发布请求 */
export interface UnifiedPublishRequest {
    contentId: string;
    platformAccountIds: string[];
    /** 是否启用 AI 多平台内容适配 */
    enableAiAdaptation?: boolean;
    /** 调度时间（可选，立即发布则不传） */
    scheduledAt?: Date;
}

/** 统一发布任务结果 */
export interface UnifiedPublishTask {
    taskId: string;
    contentId: string;
    totalAccounts: number;
    successCount: number;
    failedCount: number;
    results: Array<{
        accountId: string;
        platform: string;
        recordId: string;
        status: string;
        postId?: string;
        postUrl?: string;
        errorMessage?: string;
    }>;
    createdAt: string;
    /** index signature：使其可被 audit_log.afterData (Record<string, unknown>) 接受 */
    [key: string]: unknown;
}

/**
 * 统一发布 Service
 *
 * 设计意图：
 *  1. 屏蔽平台差异，业务侧只需提供 contentId + accountIds[]
 *  2. 调用 LLM 自动适配多平台内容（标题字数/正文长度/标签数）
 *  3. 调用各平台 Adapter 真实 API 发布
 *  4. 失败重试 3 次，指数退避（2s / 4s / 8s）
 *  5. 写入 publish_records 与 audit_log 双重审计
 */
@Injectable()
export class UnifiedPublishService {
    private readonly logger = new Logger(UnifiedPublishService.name);
    private static readonly MAX_RETRY = 3;
    private static readonly BASE_BACKOFF_MS = 2000;

    constructor(
        @InjectRepository(PublishRecordEntity)
        private readonly recordRepo: Repository<PublishRecordEntity>,
        @InjectRepository(AuditLogEntity)
        private readonly auditRepo: Repository<AuditLogEntity>,
        private readonly adapterFactory: PlatformAdapterFactory,
        private readonly accountService: PlatformAccountService,
        private readonly securityService: SecurityService,
        private readonly contentService: ContentService,
        private readonly llmRouter: LLMRouterService,
    ) { }

    /** 统一发布入口 */
    async publish(req: UnifiedPublishRequest, userId: string): Promise<UnifiedPublishTask> {
        if (!req.platformAccountIds || req.platformAccountIds.length === 0) {
            throw new BadRequestException('至少选择一个平台账号');
        }
        const content = await this.contentService.findById(req.contentId);

        const taskId = randomUUID();
        const results: UnifiedPublishTask['results'] = [];
        let successCount = 0;
        let failedCount = 0;

        for (const accountId of req.platformAccountIds) {
            try {
                const result = await this.publishToAccount(
                    content,
                    accountId,
                    userId,
                    req.enableAiAdaptation ?? true,
                );
                results.push({
                    accountId,
                    platform: result.platform,
                    recordId: result.recordId,
                    status: result.status,
                    postId: result.postId,
                    postUrl: result.postUrl,
                });
                if (result.status === 'published' || result.status === 'under_review') {
                    successCount++;
                } else {
                    failedCount++;
                }
            } catch (err) {
                failedCount++;
                const errMsg = (err as Error).message;
                this.logger.error(`发布到账号 ${accountId} 失败: ${errMsg}`);
                const record = await this.recordFailure(content.id, accountId, 'unknown', userId, errMsg);
                results.push({
                    accountId,
                    platform: 'unknown',
                    recordId: record.id,
                    status: 'failed',
                    errorMessage: errMsg,
                });
            }
        }

        const task: UnifiedPublishTask = {
            taskId,
            contentId: content.id,
            totalAccounts: req.platformAccountIds.length,
            successCount,
            failedCount,
            results,
            createdAt: new Date().toISOString(),
        };

        await this.writeAuditLog(userId, 'publish', 'unified_publish_task', taskId, task);
        this.logger.log(
            `统一发布任务完成: taskId=${taskId}, success=${successCount}, failed=${failedCount}`,
        );
        return task;
    }

    /** 单账号发布 + 重试 */
    private async publishToAccount(
        content: { id: string; title: string; body?: string; hashtags?: string[]; metadata?: Record<string, unknown> },
        accountId: string,
        userId: string,
        enableAi: boolean,
    ): Promise<{ recordId: string; platform: string; status: string; postId?: string; postUrl?: string }> {
        const account = await this.accountService.getAccountWithCredentials(accountId);
        if (account.accountStatus === 'disabled' || account.accountStatus === 'banned') {
            throw new BadRequestException(`账号 ${accountId} 状态异常（${account.accountStatus}），无法发布`);
        }
        if (!this.adapterFactory.has(account.platform)) {
            throw new BadRequestException(`平台 ${account.platform} 暂未支持`);
        }

        const adapter = this.adapterFactory.get(account.platform);
        const baseContent: PublishContentInput = {
            title: content.title,
            body: content.body,
            hashtags: content.hashtags,
            videoUrl: content.metadata?.videoUrl as string | undefined,
            coverUrl: content.metadata?.coverUrl as string | undefined,
            images: content.metadata?.images as string[] | undefined,
        };

        // AI 多平台内容适配（按平台能力截断/重组）
        const adaptedContent = enableAi
            ? await this.adaptContentForPlatform(baseContent, account.platform, adapter.getCapabilities())
            : baseContent;

        // 构造已解密的账号上下文
        const ctx: PublishAccountContext = {
            id: account.id,
            platform: account.platform,
            accessToken: account.accessToken ? this.securityService.decrypt(account.accessToken) : '',
            refreshToken: account.refreshToken ? this.securityService.decrypt(account.refreshToken) : undefined,
            openId: account.platformUserId || undefined,
            cookieData: account.cookieData ? this.securityService.decrypt(account.cookieData) : undefined,
        };

        // 重试发布（仅瞬时错误重试；永久性失败立即终止，2026-08-23 P2）
        let lastError: Error | null = null;
        for (let attempt = 1; attempt <= UnifiedPublishService.MAX_RETRY; attempt++) {
            try {
                const result: PublishResult = await adapter.publish(adaptedContent, ctx);
                const record = await this.recordSuccess(
                    content.id,
                    account.id,
                    account.platform,
                    userId,
                    result,
                    attempt,
                );
                return {
                    recordId: record.id,
                    platform: account.platform,
                    status: result.status,
                    postId: result.postId,
                    postUrl: result.postUrl,
                };
            } catch (err) {
                lastError = err as Error;
                this.logger.warn(
                    `发布失败 attempt=${attempt}/${UnifiedPublishService.MAX_RETRY}: accountId=${accountId}, err=${lastError.message}`,
                );
                // 永久性失败（内容违规/凭据无效/账号封禁等）不再盲目重试
                if (this.classifyPublishError(err) === 'permanent') {
                    this.logger.warn(
                        `判定为永久性失败，停止重试: accountId=${accountId}, err=${lastError.message}`,
                    );
                    break;
                }
                if (attempt < UnifiedPublishService.MAX_RETRY) {
                    const backoff = UnifiedPublishService.BASE_BACKOFF_MS * Math.pow(2, attempt - 1);
                    await this.sleep(backoff);
                }
            }
        }

        // 重试用尽
        const errMsg = lastError?.message || '发布失败';
        const record = await this.recordFailure(content.id, account.id, account.platform, userId, errMsg);
        return { recordId: record.id, platform: account.platform, status: 'failed' };
    }

    /** AI 适配内容：根据平台能力调整标题/正文/标签 */
    private async adaptContentForPlatform(
        content: PublishContentInput,
        platform: string,
        capabilities: { maxTitleLength: number; maxBodyLength: number },
    ): Promise<PublishContentInput> {
        try {
            const prompt = `将以下内容适配到${platform}平台，要求：
- 标题不超过${capabilities.maxTitleLength}字
- 正文不超过${capabilities.maxBodyLength}字
- 保留核心信息，调整语气符合${platform}平台风格
- 输出JSON格式：{"title":"...","body":"...","hashtags":["..."]}

原标题：${content.title}
原正文：${content.body || ''}
原标签：${(content.hashtags || []).join(',')}`;

            const result = await this.llmRouter.chat(prompt, {
                strategy: 'low-cost',
                taskType: 'chat',
                temperature: 0.7,
                timeout: 15000,
            });

            const parsed = this.parseAdaptedContent(result.content, content, capabilities);
            this.logger.log(`AI 内容适配成功: platform=${platform}, model=${result.model}`);
            return { ...content, ...parsed };
        } catch (err) {
            this.logger.warn(`AI 内容适配失败，使用原始内容: ${(err as Error).message}`);
            // 降级：直接按平台能力截断
            return {
                ...content,
                title: content.title.slice(0, capabilities.maxTitleLength),
                body: (content.body || '').slice(0, capabilities.maxBodyLength),
                hashtags: (content.hashtags || []).slice(0, 10),
            };
        }
    }

    private parseAdaptedContent(
        raw: string,
        fallback: PublishContentInput,
        capabilities: { maxTitleLength: number; maxBodyLength: number },
    ): { title: string; body?: string; hashtags?: string[] } {
        try {
            // 提取 JSON 片段
            const match = raw.match(/\{[\s\S]*\}/);
            if (!match) throw new Error('未找到 JSON');
            const obj = JSON.parse(match[0]) as { title?: string; body?: string; hashtags?: string[] };
            return {
                title: (obj.title || fallback.title).slice(0, capabilities.maxTitleLength),
                body: obj.body || fallback.body,
                hashtags: Array.isArray(obj.hashtags) ? obj.hashtags.slice(0, 10) : fallback.hashtags,
            };
        } catch {
            return {
                title: fallback.title.slice(0, capabilities.maxTitleLength),
                body: (fallback.body || '').slice(0, capabilities.maxBodyLength),
                hashtags: (fallback.hashtags || []).slice(0, 10),
            };
        }
    }

    /** 查询发布任务状态：聚合 task 下所有 publish_record */
    async getPublishStatus(taskId: string): Promise<UnifiedPublishTask> {
        const audit = await this.auditRepo.findOne({
            where: { entityType: 'unified_publish_task', entityId: taskId, action: 'publish' },
        });
        if (!audit) {
            throw new NotFoundException(`发布任务 ${taskId} 不存在`);
        }
        return audit.afterData as unknown as UnifiedPublishTask;
    }

    /** 查询发布数据回流：调用各平台 adapter.getContentAnalytics */
    async getPublishAnalytics(contentId: string, platform?: string): Promise<PlatformContentAnalytics[]> {
        const records = await this.recordRepo.find({
            where: platform ? { contentId, platform } : { contentId },
        });
        if (records.length === 0) {
            throw new NotFoundException(`未找到内容 ${contentId} 在平台 ${platform || 'all'} 的发布记录`);
        }

        const analytics: PlatformContentAnalytics[] = [];
        for (const record of records) {
            if (!record.platformPostId || record.status !== 'published') continue;
            if (!record.accountId) continue;
            if (!this.adapterFactory.has(record.platform)) continue;

            try {
                const account = await this.accountService.getAccountWithCredentials(record.accountId);
                const adapter = this.adapterFactory.get(record.platform);
                if (!adapter.getContentAnalytics) continue;

                const ctx: PublishAccountContext = {
                    id: account.id,
                    platform: account.platform,
                    accessToken: account.accessToken ? this.securityService.decrypt(account.accessToken) : '',
                    openId: account.platformUserId || undefined,
                };
                const data = await adapter.getContentAnalytics(record.platformPostId, ctx);
                analytics.push(data);
            } catch (err) {
                this.logger.warn(
                    `获取发布数据失败: recordId=${record.id}, err=${(err as Error).message}`,
                );
            }
        }
        return analytics;
    }

    // ============ 私有辅助方法 ============

    /**
     * 发布错误分类（2026-08-23 P2）：permanent=重试无意义，transient=可退避重试。
     *
     * 永久性失败信号（按优先级）：
     *   1. NestJS 4xx 语义异常（BadRequest/Unauthorized/Forbidden/NotFound）
     *   2. axios 风格 err.response.status ∈ [400,499]（业务错误码）
     *   3. 错误消息命中业务永久关键词（违规/凭据/封禁等）
     * 其余（网络抖动、超时、5xx、限流）默认视为瞬时错误参与重试。
     */
    private classifyPublishError(err: unknown): 'permanent' | 'transient' {
        if (
            err instanceof BadRequestException ||
            err instanceof UnauthorizedException ||
            err instanceof ForbiddenException ||
            err instanceof NotFoundException
        ) {
            return 'permanent';
        }
        const candidate = err as {
            response?: { status?: number };
            code?: string;
            message?: string;
        } | null;
        const status = candidate?.response?.status;
        if (typeof status === 'number') {
            return status >= 500 ? 'transient' : 'permanent';
        }
        const msg = `${candidate?.message ?? ''}`.toLowerCase();
        const permanentKeywords = [
            'violation', // 内容违规
            'violat', // 违规类前缀兜底
            '敏感', '违规', '审核不通过', '内容不符合',
            'invalid_credential', 'invalid credential', 'invalid token', 'token 失效', '凭证无效', '凭据',
            'banned', '封禁', '账号异常',
            'unauthorized', 'forbidden',
            'not supported', '暂不支持',
        ];
        if (permanentKeywords.some((kw) => msg.includes(kw))) return 'permanent';
        return 'transient';
    }

    private async recordSuccess(
        contentId: string,
        accountId: string,
        platform: string,
        userId: string,
        result: PublishResult,
        attempt: number,
    ): Promise<PublishRecordEntity> {
        const record = this.recordRepo.create({
            contentId,
            platform,
            accountId,
            status: result.status === 'failed' ? 'failed' : (result.status as 'published' | 'under_review'),
            platformPostId: result.postId,
            platformPostUrl: result.postUrl,
            publishedAt: result.status === 'published' ? new Date() : undefined,
            retryCount: attempt - 1,
            createdBy: userId,
        });
        return this.recordRepo.save(record);
    }

    private async recordFailure(
        contentId: string,
        accountId: string,
        platform: string,
        userId: string,
        errorMessage: string,
    ): Promise<PublishRecordEntity> {
        const record = this.recordRepo.create({
            contentId,
            platform,
            accountId,
            status: 'failed',
            errorMessage,
            createdBy: userId,
        });
        return this.recordRepo.save(record);
    }

    private async writeAuditLog(
        userId: string,
        action: 'publish',
        entityType: string,
        entityId: string,
        afterData: Record<string, unknown>,
    ): Promise<void> {
        try {
            const log = this.auditRepo.create({ userId, action, entityType, entityId, afterData });
            await this.auditRepo.save(log);
        } catch (err) {
            this.logger.warn(`写入审计日志失败: ${(err as Error).message}`);
        }
    }

    private sleep(ms: number): Promise<void> {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }
}
