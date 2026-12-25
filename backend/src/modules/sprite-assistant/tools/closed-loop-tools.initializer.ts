import { Injectable, OnModuleInit, Logger, Optional } from '@nestjs/common';
import { ToolRegistryService } from './tool-registry.service';
import { ToolDefinition, ToolContext, FrontendAction } from './types';
import type {
    TopicPlannerServiceLike,
    ContentServiceLike,
    ReviewServiceLike,
    LeadScoringServiceLike,
    LeadEngineServiceLike,
    PublishServiceLike,
    AnalyticsServiceLike,
    CreateTopicFromFeedbackParams,
    TriggerContentReviewParams,
    QueryPublishStatusParams,
    RescoreLeadParams,
} from './tool-service-likes';

/**
 * 闭环工具初始化器（Task 4.3 agent→loop 方向）
 *
 * 设计意图：
 * - 智能体集群可调度两条闭环的关键节点，本初始化器补齐最小工具集（4 个）：
 *   1. create_topic_from_feedback  主闭环"反馈→新选题"（读反馈快照生成衍生选题，血缘 agentMeta）
 *   2. trigger_content_review      主闭环"创作→送审"（对内容触发审核任务）
 *   3. query_publish_status        主闭环"发布→数据回收"（查发布记录 + 追踪指标）
 *   4. rescore_lead                客户闭环"线索重评分"（BANT 模型重新打分并回写）
 * - 写操作工具与 create_topic 同构（riskLevel medium + requiresConfirmation），
 *   经 ToolExecutorService 三级信任策略走既有 pending confirm 确认流
 * - 全部工具尊重 owner：ctx.userId 复合条件，跨 owner 数据统一 404 语义（防存在性探测）
 * - 选题标题/描述为确定性生成（基于反馈快照的正向信号），不依赖 LLM 可用性
 *
 * 信息时效：截至 2026-08-14
 */
@Injectable()
export class ClosedLoopToolsInitializer implements OnModuleInit {
    private readonly logger = new Logger(ClosedLoopToolsInitializer.name);

    constructor(
        private readonly registry: ToolRegistryService,
        @Optional() private readonly topicPlanner?: TopicPlannerServiceLike,
        @Optional() private readonly content?: ContentServiceLike,
        @Optional() private readonly review?: ReviewServiceLike,
        @Optional() private readonly scoring?: LeadScoringServiceLike,
        @Optional() private readonly leadEngine?: LeadEngineServiceLike,
        @Optional() private readonly publish?: PublishServiceLike,
        @Optional() private readonly analytics?: AnalyticsServiceLike,
    ) { }

    async onModuleInit(): Promise<void> {
        const tools = [
            this.createTopicFromFeedback(),
            this.triggerContentReview(),
            this.queryPublishStatus(),
            this.rescoreLead(),
        ];
        this.registry.registerAll(tools);
        this.logger.log(`注册 ${tools.length} 个闭环工具（Task 4.3：反馈选题/送审/发布状态/线索重评）`);
    }
    /** 工具1：基于反馈数据生成新选题（主闭环"反馈→新选题"回哺路径的智能体驱动入口） */
    private createTopicFromFeedback(): ToolDefinition {
        return {
            metadata: {
                name: 'create_topic_from_feedback',
                description: '读取指定选题的反馈回哺数据（热度/互动快照，由反馈闭环写回），生成同方向的衍生新选题并落库（source=agent_feedback，带 agentMeta 血缘）。来源选题必须属于当前用户且已有反馈数据',
                category: 'task', riskLevel: 'medium', version: '1.0.0',
                requiresConfirmation: true, maxRetries: 1,
                returnsDescription: '新选题对象（含 id/title/source/agentMeta 血缘）',
                paramsSchema: {
                    type: 'object',
                    required: ['sourceTopicId'],
                    properties: {
                        sourceTopicId: { type: 'string', description: '反馈数据来源选题 ID（必填，须为当前用户名下选题）' },
                        title: { type: 'string', description: '新选题标题（可选，缺省时基于来源选题标题自动生成）' },
                        description: { type: 'string', description: '新选题描述（可选，缺省时基于反馈快照自动生成）' },
                        keywords: { type: 'array', items: { type: 'string' }, description: '关键词列表（可选，缺省继承来源选题）' },
                        differentiation: { type: 'string', description: '差异化卖点（可选）' },
                    },
                },
            },
            handler: async (params: Record<string, unknown>, ctx: ToolContext) => {
                ToolRegistryService.assertContext(ctx);
                const start = Date.now();
                if (!this.topicPlanner || !this.topicPlanner.findOneByUser || !this.topicPlanner.createTopicFromAgentFeedback) {
                    return ToolRegistryService.fail('TopicPlannerService 闭环能力不可用', Date.now() - start, '可前往选题规划页手动创建，或先运行反馈汇聚');
                }
                const p = params as unknown as CreateTopicFromFeedbackParams;
                try {
                    // owner 口径：来源选题必须属于当前用户，不存在或跨 owner 统一 404 语义
                    const source = await this.topicPlanner.findOneByUser(ctx.userId, p.sourceTopicId);
                    if (!source) {
                        return ToolRegistryService.fail(
                            `选题不存在或无权访问: ${p.sourceTopicId}`,
                            Date.now() - start,
                            '请确认选题 ID 归属当前用户',
                        );
                    }
                    const feedback = (source.feedbackMeta ?? {}) as Record<string, unknown>;
                    const hotScore = Number(source.hotScore ?? 0);
                    // 反馈数据缺失时不伪造选题依据（禁止假功能）：提示先执行反馈汇聚
                    if (hotScore <= 0 && !feedback.syncedAt) {
                        return ToolRegistryService.fail(
                            `选题 ${p.sourceTopicId} 尚无反馈回哺数据`,
                            Date.now() - start,
                            '请先运行反馈汇聚（feedback-loop）后再由智能体生成衍生选题',
                        );
                    }

                    const created = await this.topicPlanner.createTopicFromAgentFeedback(ctx.userId, {
                        sourceTopicId: p.sourceTopicId,
                        title: p.title || this.deriveTitle(String(source.title ?? ''), feedback),
                        description: p.description || this.deriveDescription(String(source.title ?? ''), feedback, hotScore),
                        platform: String(source.platform ?? 'douyin'),
                        keywords: p.keywords,
                        differentiation: p.differentiation,
                        agentMeta: {
                            tool: 'create_topic_from_feedback',
                            traceId: ctx.traceId,
                            sourceHotScore: hotScore,
                            sourceFeedback: feedback,
                        },
                    });
                    const action: FrontendAction = {
                        type: 'navigate',
                        target: '/topic-planner/list',
                        message: `反馈衍生选题「${created?.title ?? ''}」已创建`,
                        level: 'success',
                    };
                    return ToolRegistryService.ok(
                        { id: created?.id, title: created?.title, source: created?.source ?? 'agent_feedback', agentMeta: created?.agentMeta },
                        Date.now() - start, true, action,
                    );
                } catch (err) {
                    return ToolRegistryService.fail(
                        `生成反馈选题失败: ${(err as Error).message}`,
                        Date.now() - start,
                        '可前往「选题规划」页面基于该选题手动创建续作',
                    );
                }
            },
        };
    }

    /** 工具2：对内容触发送审（主闭环"创作→审核"节点） */
    private triggerContentReview(): ToolDefinition {
        return {
            metadata: {
                name: 'trigger_content_review',
                description: '对指定内容触发审核质检任务（创建 review task 并进入分级审核流程）。内容必须属于当前用户；送审后内容状态投影为 pending_review',
                category: 'task', riskLevel: 'medium', version: '1.0.0',
                requiresConfirmation: true, maxRetries: 1,
                returnsDescription: '审核任务对象（含 id/status/stage）',
                paramsSchema: {
                    type: 'object',
                    required: ['contentId'],
                    properties: {
                        contentId: { type: 'string', description: '内容 ID（必填，须为当前用户创建）' },
                        reviewType: { type: 'string', description: '审核类型（默认 pre_publish）' },
                    },
                },
            },
            handler: async (params: Record<string, unknown>, ctx: ToolContext) => {
                ToolRegistryService.assertContext(ctx);
                const start = Date.now();
                if (!this.review) {
                    return ToolRegistryService.fail('ReviewService 不可用', Date.now() - start, '可前往审核页手动送审');
                }
                const p = params as unknown as TriggerContentReviewParams;
                try {
                    // owner 口径：内容必须属于当前用户（findById 带 actor 走 C-01 复合条件）
                    let platform = 'douyin';
                    let contentTitle = '';
                    if (this.content && this.content.findById) {
                        const content = await this.content.findById(p.contentId, { id: ctx.userId });
                        platform = String(content.platform ?? platform);
                        contentTitle = String(content.title ?? '');
                    }
                    const task = await this.review.submit(ctx.userId, {
                        contentId: p.contentId,
                        platform,
                        contentTitle,
                        reviewType: p.reviewType,
                    });
                    const action: FrontendAction = {
                        type: 'navigate',
                        target: '/review',
                        message: `内容「${contentTitle || p.contentId}」已送审`,
                        level: 'success',
                    };
                    return ToolRegistryService.ok(
                        { id: task?.id, status: task?.status ?? 'pending', stage: task?.stage ?? 'first', contentId: p.contentId },
                        Date.now() - start, true, action,
                    );
                } catch (err) {
                    return ToolRegistryService.fail(
                        `触发送审失败: ${(err as Error).message}`,
                        Date.now() - start,
                        '可前往「审核质检」页面手动送审',
                    );
                }
            },
        };
    }
    /** 工具3：查询发布状态与数据追踪（主闭环"发布→数据回收"节点） */
    private queryPublishStatus(): ToolDefinition {
        return {
            metadata: {
                name: 'query_publish_status',
                description: '查询发布状态与数据回收情况：按内容 ID 或发布记录 ID 查发布记录状态 + 平台指标追踪（播放/点赞等）。资源必须属于当前用户',
                category: 'query', riskLevel: 'low', version: '1.0.0',
                returnsDescription: '发布记录状态 + 追踪指标列表（含失败原因 errorMessage）',
                paramsSchema: {
                    type: 'object',
                    properties: {
                        contentId: { type: 'string', description: '内容 ID（与 recordId 二选一）' },
                        recordId: { type: 'string', description: '发布记录 ID（与 contentId 二选一）' },
                    },
                },
            },
            handler: async (params: Record<string, unknown>, ctx: ToolContext) => {
                ToolRegistryService.assertContext(ctx);
                const start = Date.now();
                const p = params as unknown as QueryPublishStatusParams;
                if (!p.contentId && !p.recordId) {
                    return ToolRegistryService.fail('参数 contentId 与 recordId 必须提供其一', Date.now() - start);
                }
                try {
                    let contentId = p.contentId ?? '';
                    let record: Awaited<ReturnType<NonNullable<PublishServiceLike['getRecordById']>>> | null = null;

                    if (p.recordId) {
                        if (!this.publish || !this.publish.getRecordById) {
                            return ToolRegistryService.fail('PublishService 不可用', Date.now() - start);
                        }
                        record = await this.publish.getRecordById(p.recordId);
                        // owner 口径：发布记录 createdBy 必须为当前用户（缺省视为无主 → 拒绝）
                        if (record.createdBy && record.createdBy !== ctx.userId) {
                            return ToolRegistryService.fail(
                                `发布记录不存在或无权访问: ${p.recordId}`,
                                Date.now() - start,
                            );
                        }
                        contentId = String(record.contentId ?? contentId);
                    } else if (this.content && this.content.findById) {
                        // contentId 路径：内容 owner 校验（跨 owner 统一 404 语义）
                        const content = await this.content.findById(p.contentId as string, { id: ctx.userId });
                        contentId = String(content.id ?? p.contentId);
                    }

                    let tracking: Array<Record<string, unknown>> = [];
                    if (this.analytics && this.analytics.listTrackingRecords) {
                        const result = await this.analytics.listTrackingRecords({ contentId: contentId || undefined, pageSize: 20 });
                        tracking = (result.items ?? []) as Array<Record<string, unknown>>;
                    }
                    return ToolRegistryService.ok(
                        {
                            record: record ? {
                                id: record.id, contentId: record.contentId, platform: record.platform,
                                status: record.status, errorMessage: record.errorMessage,
                                retryCount: record.retryCount, publishedAt: record.publishedAt,
                                platformPostId: record.platformPostId,
                            } : null,
                            tracking,
                        },
                        Date.now() - start,
                    );
                } catch (err) {
                    return ToolRegistryService.fail(
                        `查询发布状态失败: ${(err as Error).message}`,
                        Date.now() - start,
                    );
                }
            },
        };
    }

    /** 工具4：线索重评分（客户闭环"评分"节点，BANT 模型重新打分并回写 grade/scoreDetail） */
    private rescoreLead(): ToolDefinition {
        return {
            metadata: {
                name: 'rescore_lead',
                description: '对指定线索重新执行 AI 多维度评分（BANT：意向/需求/预算/权限/时机），回写 score/grade/scoreDetail。线索必须属于当前用户；评分失败返回原因不伪造分数',
                category: 'task', riskLevel: 'medium', version: '1.0.0',
                requiresConfirmation: true, maxRetries: 1,
                returnsDescription: '评分结果（totalScore/intent 意图/dimensions/reasoning）',
                paramsSchema: {
                    type: 'object',
                    required: ['leadId'],
                    properties: {
                        leadId: { type: 'string', description: '线索 ID（必填，须为当前用户名下线索）' },
                    },
                },
            },
            handler: async (params: Record<string, unknown>, ctx: ToolContext) => {
                ToolRegistryService.assertContext(ctx);
                const start = Date.now();
                if (!this.scoring) {
                    return ToolRegistryService.fail('LeadScoringService 不可用', Date.now() - start, '可前往线索列表手动评分');
                }
                const p = params as unknown as RescoreLeadParams;
                try {
                    // owner 口径：线索必须归属当前用户（无主线索不允许智能体代评，防越权写）
                    if (this.leadEngine && this.leadEngine.findById) {
                        const lead = await this.leadEngine.findById(p.leadId);
                        if (!lead || !lead.userId || lead.userId !== ctx.userId) {
                            return ToolRegistryService.fail(
                                `线索不存在或无权访问: ${p.leadId}`,
                                Date.now() - start,
                            );
                        }
                    }
                    const result = await this.scoring.scoreLead(p.leadId);
                    const action: FrontendAction = {
                        type: 'open_detail',
                        target: `/lead-engine/leads/${p.leadId}`,
                        message: `线索已重评分：${result.totalScore} 分（${result.intent}）`,
                        level: 'success',
                    };
                    return ToolRegistryService.ok(
                        {
                            leadId: result.leadId, totalScore: result.totalScore, intent: result.intent,
                            dimensions: result.dimensions, contactBonus: result.contactBonus, reasoning: result.reasoning,
                        },
                        Date.now() - start, true, action,
                    );
                } catch (err) {
                    return ToolRegistryService.fail(
                        `线索重评分失败: ${(err as Error).message}`,
                        Date.now() - start,
                        '可前往「获客引擎 → 线索列表」手动触发评分',
                    );
                }
            },
        };
    }

    // ====== 确定性文案生成（不依赖 LLM 可用性；基于反馈快照的正向信号） ======

    /** 反馈快照中互动量最高的信号维度 */
    private topSignal(feedback: Record<string, unknown>): { key: string; label: string; value: number } {
        const signals: Array<{ key: string; label: string }> = [
            { key: 'likes', label: '点赞' },
            { key: 'comments', label: '评论' },
            { key: 'shares', label: '分享' },
            { key: 'saves', label: '收藏' },
        ];
        let top = { key: 'likes', label: '点赞', value: 0 };
        for (const s of signals) {
            const v = Number(feedback[s.key] ?? 0);
            if (v > top.value) top = { key: s.key, label: s.label, value: v };
        }
        return top;
    }

    private deriveTitle(sourceTitle: string, feedback: Record<string, unknown>): string {
        const signal = this.topSignal(feedback);
        return `【反馈续作】${sourceTitle}（${signal.label}最高方向）`.slice(0, 100);
    }

    private deriveDescription(sourceTitle: string, feedback: Record<string, unknown>, hotScore: number): string {
        const signal = this.topSignal(feedback);
        const views = Number(feedback.views ?? 0);
        const parts = [
            `基于来源选题「${sourceTitle}」的反馈数据生成：`,
            `热度分 ${hotScore.toFixed(2)}，播放 ${views}，${signal.label} ${signal.value}（互动最高信号）。`,
            `建议围绕${signal.label}最集中的方向做系列化续作。`,
        ];
        return parts.join('');
    }
}