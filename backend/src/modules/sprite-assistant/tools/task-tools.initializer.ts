import { Injectable, OnModuleInit, Logger, Optional } from '@nestjs/common';
import { ToolRegistryService } from './tool-registry.service';
import { ToolDefinition, ToolContext, FrontendAction } from './types';
import type {
    TopicPlannerServiceLike,
    ContentServiceLike,
    CustomerFollowupServiceLike,
    LeadEngineServiceLike,
} from './tool-service-likes';

/**
 * 任务工具初始化器（写操作 - 真实修改业务数据）
 *
 * 设计意图：
 * - 所有 task 类工具 riskLevel 不低于 medium，全部 requiresConfirmation
 * - 真实调用业务 Service.create/capture/schedulePublish/updateTags 等
 * - trustLevel='confirm' 时由编排引擎强制二次确认，工具内不再重复确认
 * - 失败时返回 fallback 建议（如"建议去对应页面手动创建"）
 *
 * 工具清单：
 * - create_topic        创建选题（调用 TopicPlannerService.create）
 * - create_content      创建内容草稿（调用 ContentService.create）
 * - create_followup_task 创建跟进任务（调用 CustomerFollowupService.createTask）
 * - create_lead         捕获线索（调用 LeadEngineService.capture）
 *
 * 信息时效：截至 2026-07-18
 */
@Injectable()
export class TaskToolsInitializer implements OnModuleInit {
    private readonly logger = new Logger(TaskToolsInitializer.name);

    constructor(
        private readonly registry: ToolRegistryService,
        @Optional() private readonly topicPlanner?: TopicPlannerServiceLike,
        @Optional() private readonly content?: ContentServiceLike,
        @Optional() private readonly followup?: CustomerFollowupServiceLike,
        @Optional() private readonly leadEngine?: LeadEngineServiceLike,
    ) { }

    async onModuleInit(): Promise<void> {
        const tools = [
            this.createTopic(),
            this.createContent(),
            this.createFollowupTask(),
            this.createLead(),
        ];
        this.registry.registerAll(tools);
        this.logger.log(`注册 ${tools.length} 个任务工具（第一批：选题/内容/跟进/线索）`);
    }

    /** 工具1：创建选题 */
    private createTopic(): ToolDefinition {
        return {
            metadata: {
                name: 'create_topic',
                description: '创建一个新的选题（草稿状态）。调用 TopicPlannerService.create 真实写入数据库',
                category: 'task', riskLevel: 'medium', version: '1.0.0',
                requiresConfirmation: true, maxRetries: 2,
                returnsDescription: '创建成功的选题对象（含 id/title/status）',
                paramsSchema: {
                    type: 'object',
                    required: ['title'],
                    properties: {
                        title: { type: 'string', description: '选题标题（必填，最多100字）' },
                        description: { type: 'string', description: '选题描述/选题方向说明' },
                        platform: { type: 'string', enum: ['douyin', 'xiaohongshu', 'wechat_channel'] },
                        contentFormat: { type: 'string', enum: ['short_video', 'long_video', 'graphic', 'article'], default: 'short_video' },
                        targetAudience: { type: 'string', description: '目标受众描述' },
                        keywords: { type: 'array', items: { type: 'string' }, description: '关键词列表' },
                        differentiation: { type: 'string', description: '差异化卖点' },
                        difficulty: { type: 'integer', description: '难度1-10', default: 5 },
                        expectedEffect: { type: 'number', description: '预期效果（播放量/点赞数）', default: 0 },
                    },
                },
            },
            handler: async (params: Record<string, unknown>, ctx: ToolContext) => {
                ToolRegistryService.assertContext(ctx);
                if (!this.topicPlanner) {
                    return ToolRegistryService.fail('TopicPlannerService 不可用', 0, '请在选题规划页面手动创建');
                }
                const start = Date.now();
                try {
                    const created = await this.topicPlanner.create(ctx.userId, params);
                    const action: FrontendAction = {
                        type: 'navigate',
                        target: '/topic-planner/list',
                        message: `选题「${created?.title || ''}」已创建`,
                        level: 'success',
                    };
                    return ToolRegistryService.ok(
                        { id: created?.id, title: created?.title, status: created?.status || 'draft' },
                        Date.now() - start, true, action,
                    );
                } catch (err) {
                    return ToolRegistryService.fail(
                        `创建选题失败: ${(err as Error).message}`,
                        Date.now() - start,
                        '建议前往「选题规划 → 新建选题」页面手动创建',
                    );
                }
            },
        };
    }

    /** 工具2：创建内容草稿 */
    private createContent(): ToolDefinition {
        return {
            metadata: {
                name: 'create_content',
                description: '创建内容草稿（status=draft）。调用 ContentService.create 真实写入数据库',
                category: 'task', riskLevel: 'medium', version: '1.0.0',
                requiresConfirmation: true, maxRetries: 2,
                returnsDescription: '创建成功的内容对象（含 id/title/status）',
                paramsSchema: {
                    type: 'object',
                    required: ['title', 'body'],
                    properties: {
                        title: { type: 'string', description: '内容标题（必填）' },
                        body: { type: 'string', description: '内容正文（必填，支持富文本）' },
                        type: { type: 'string', enum: ['graphic', 'video', 'article'], default: 'graphic' },
                        platform: { type: 'string', enum: ['douyin', 'xiaohongshu', 'wechat_channel'] },
                        hashtags: { type: 'array', items: { type: 'string' }, description: '话题标签' },
                        coverImage: { type: 'string', description: '封面图 URL' },
                    },
                },
            },
            handler: async (params: Record<string, unknown>, ctx: ToolContext) => {
                ToolRegistryService.assertContext(ctx);
                if (!this.content) {
                    return ToolRegistryService.fail('ContentService 不可用', 0, '请前往「内容管理 → 创建内容」页面手动创建');
                }
                const start = Date.now();
                try {
                    const dto = { ...params, status: 'draft' };
                    const created = await this.content.create(dto, ctx.userId);
                    const action: FrontendAction = {
                        type: 'navigate',
                        target: `/content/${created?.id || ''}/edit`,
                        message: `内容「${created?.title || ''}」草稿已创建`,
                        level: 'success',
                    };
                    return ToolRegistryService.ok(
                        { id: created?.id, title: created?.title, status: created?.status || 'draft' },
                        Date.now() - start, true, action,
                    );
                } catch (err) {
                    return ToolRegistryService.fail(
                        `创建内容失败: ${(err as Error).message}`,
                        Date.now() - start,
                        '建议前往「内容管理 → 创建内容」页面手动创建',
                    );
                }
            },
        };
    }

    /** 工具3：创建跟进任务 */
    private createFollowupTask(): ToolDefinition {
        return {
            metadata: {
                name: 'create_followup_task',
                description: '创建客户跟进任务。调用 CustomerFollowupService.createTask 真实写入数据库',
                category: 'task', riskLevel: 'medium', version: '1.0.0',
                requiresConfirmation: true, maxRetries: 2,
                returnsDescription: '创建成功的跟进任务对象',
                paramsSchema: {
                    type: 'object',
                    required: ['title'],
                    properties: {
                        title: { type: 'string', description: '任务标题（必填，最多200字）' },
                        description: { type: 'string', description: '任务描述' },
                        leadId: { type: 'string', description: '关联线索 ID' },
                        customerId: { type: 'string', description: '关联客户 ID' },
                        dueDate: { type: 'string', description: '计划完成时间（ISO 8601）' },
                        priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'], default: 'medium' },
                        assignedTo: { type: 'string', description: '分配给的团队成员 ID' },
                    },
                },
            },
            handler: async (params: Record<string, unknown>, ctx: ToolContext) => {
                ToolRegistryService.assertContext(ctx);
                if (!this.followup) {
                    return ToolRegistryService.fail('CustomerFollowupService 不可用', 0, '请前往「客户跟进 → 任务列表」页面手动创建');
                }
                const start = Date.now();
                try {
                    // 类型断言：handler 入参为 Record<string, unknown>，需断言为 createTask 期望的具体形状
                    const taskDto = params as {
                        leadId?: string;
                        customerId?: string;
                        title: string;
                        description?: string;
                        dueDate?: string;
                        priority?: string;
                        assignedTo?: string;
                    };
                    const created = await this.followup.createTask(taskDto);
                    const action: FrontendAction = {
                        type: 'navigate',
                        target: '/customer-followup/tasks',
                        message: `跟进任务「${created?.title || ''}」已创建`,
                        level: 'success',
                    };
                    return ToolRegistryService.ok(
                        { id: created?.id, title: created?.title, status: created?.status || 'pending' },
                        Date.now() - start, true, action,
                    );
                } catch (err) {
                    return ToolRegistryService.fail(
                        `创建跟进任务失败: ${(err as Error).message}`,
                        Date.now() - start,
                        '建议前往「客户跟进 → 任务列表」页面手动创建',
                    );
                }
            },
        };
    }

    /** 工具4：捕获线索 */
    private createLead(): ToolDefinition {
        return {
            metadata: {
                name: 'create_lead',
                description: '手动捕获一条新线索。调用 LeadEngineService.capture 真实写入数据库',
                category: 'task', riskLevel: 'medium', version: '1.0.0',
                requiresConfirmation: true, maxRetries: 2,
                returnsDescription: '创建成功的线索对象（含 id/source/status）',
                paramsSchema: {
                    type: 'object',
                    required: ['source', 'platform'],
                    properties: {
                        source: { type: 'string', description: '线索来源（如评论/私信/外部导入）' },
                        platform: { type: 'string', enum: ['douyin', 'xiaohongshu', 'wechat_channel'] },
                        contactInfo: { type: 'string', description: '联系方式（手机号/微信号等）' },
                        content: { type: 'string', description: '线索内容/用户原话' },
                    },
                },
            },
            handler: async (params: Record<string, unknown>, ctx: ToolContext) => {
                ToolRegistryService.assertContext(ctx);
                if (!this.leadEngine) {
                    return ToolRegistryService.fail('LeadEngineService 不可用', 0, '请前往「获客引擎 → 线索列表」页面手动录入');
                }
                const start = Date.now();
                try {
                    // 类型断言：handler 入参为 Record<string, unknown>，需断言为 capture 期望的具体形状
                    const leadDto = params as {
                        source: string;
                        platform: string;
                        contactInfo?: string;
                        content: string;
                    };
                    const created = await this.leadEngine.capture(leadDto);
                    const action: FrontendAction = {
                        type: 'navigate',
                        target: '/lead-engine/leads',
                        message: `线索已捕获（来源：${created?.source || ''}）`,
                        level: 'success',
                    };
                    return ToolRegistryService.ok(
                        { id: created?.id, source: created?.source, status: created?.status || 'new' },
                        Date.now() - start, true, action,
                    );
                } catch (err) {
                    return ToolRegistryService.fail(
                        `捕获线索失败: ${(err as Error).message}`,
                        Date.now() - start,
                        '建议前往「获客引擎 → 线索列表」页面手动录入',
                    );
                }
            },
        };
    }
}
