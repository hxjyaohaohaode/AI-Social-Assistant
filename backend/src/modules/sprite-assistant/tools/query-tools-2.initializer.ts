import { Injectable, OnModuleInit, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ToolRegistryService } from './tool-registry.service';
import { ToolDefinition, ToolResult, ToolContext } from './types';
import { AiTaskEntity } from '../../ai/entities/ai-task.entity';
import type {
    CustomerFollowupServiceLike,
    PublishServiceLike,
    AnalyticsServiceLike,
    LeadEngineServiceLike,
    QueryFollowupTasksParams,
    QueryPublishRecordsParams,
    QueryAnalyticsParams,
    QueryAiHistoryParams,
    QueryCustomerProfileParams,
} from './tool-service-likes';

/**
 * 查询工具初始化器（第二批：跟进任务/发布记录/数据分析/AI历史/客户画像）
 * 信息时效：截至 2026-07-18
 */
@Injectable()
export class QueryTools2Initializer implements OnModuleInit {
    private readonly logger = new Logger(QueryTools2Initializer.name);

    constructor(
        private readonly registry: ToolRegistryService,
        @Optional() private readonly followup?: CustomerFollowupServiceLike,
        @Optional() private readonly publish?: PublishServiceLike,
        @Optional() private readonly analytics?: AnalyticsServiceLike,
        @Optional() private readonly leadEngine?: LeadEngineServiceLike,
        @Optional() @InjectRepository(AiTaskEntity) private readonly aiTaskRepo?: Repository<AiTaskEntity>,
    ) { }

    async onModuleInit(): Promise<void> {
        // 类型断言：各工具返回 ToolDefinition<具体Params>，需统一擦除为 ToolDefinition 注册
        const tools = [
            this.queryFollowupTasks(),
            this.queryPublishRecords(),
            this.queryAnalytics(),
            this.queryAiHistory(),
            this.queryCustomerProfile(),
        ]as unknown as ToolDefinition[]; 
        this.registry.registerAll(tools);
        this.logger.log(`注册 ${tools.length} 个查询工具（第二批）`);
    }

    private queryFollowupTasks(): ToolDefinition<QueryFollowupTasksParams> {
        return {
            metadata: {
                name: 'query_followup_tasks',
                description: '查询跟进任务列表，可按状态/日期过滤。用于"今日待跟进""未完成任务"等场景',
                category: 'query', riskLevel: 'low', version: '1.0.0',
                returnsDescription: '任务列表（id/标题/状态/截止时间/客户信息）',
                paramsSchema: {
                    type: 'object',
                    properties: {
                        status: { type: 'string' },
                        today: { type: 'boolean', default: false },
                    },
                },
            },
            handler: async (params: QueryFollowupTasksParams, ctx: ToolContext): Promise<ToolResult> => {
                const start = Date.now();
                if (!this.followup) return ToolRegistryService.fail('CustomerFollowupService 不可用', Date.now() - start);
                try {
                    if (params.today) {
                        const items = await this.followup.listTodayTasks(ctx.userId);
                        return ToolRegistryService.ok({ items, total: items.length }, Date.now() - start);
                    }
                    const result = await this.followup.getTasks({ status: params.status });
                    return ToolRegistryService.ok(result, Date.now() - start);
                } catch (err) {
                    return ToolRegistryService.fail((err as Error).message, Date.now() - start);
                }
            },
        };
    }

    private queryPublishRecords(): ToolDefinition<QueryPublishRecordsParams> {
        return {
            metadata: {
                name: 'query_publish_records',
                description: '查询发布记录，可按状态/平台过滤。用于"发布历史""待发布""发布失败"等场景',
                category: 'query', riskLevel: 'low', version: '1.0.0',
                returnsDescription: '发布记录列表（id/内容/账号/平台/状态/时间）',
                paramsSchema: {
                    type: 'object',
                    properties: {
                        page: { type: 'integer', default: 1 },
                        limit: { type: 'integer', default: 20 },
                        status: { type: 'string' },
                    },
                },
            },
            handler: async (params: QueryPublishRecordsParams, _ctx: ToolContext): Promise<ToolResult> => {
                const start = Date.now();
                if (!this.publish) return ToolRegistryService.fail('PublishService 不可用', Date.now() - start);
                try {
                    const result = await this.publish.getRecords(params.page || 1, params.limit || 20, { status: params.status });
                    return ToolRegistryService.ok(result, Date.now() - start);
                } catch (err) {
                    return ToolRegistryService.fail((err as Error).message, Date.now() - start);
                }
            },
        };
    }

    private queryAnalytics(): ToolDefinition<QueryAnalyticsParams> {
        return {
            metadata: {
                name: 'query_analytics',
                description: '查询数据分析结果，可按维度/时间范围过滤。用于"趋势分析""数据对比""内容排行"等场景',
                category: 'query', riskLevel: 'low', version: '1.0.0',
                returnsDescription: '分析结果（趋势曲线/排行/对比数据）',
                paramsSchema: {
                    type: 'object',
                    properties: {
                        metric: { type: 'string', enum: ['trends', 'ranking', 'platform_distribution'], default: 'trends' },
                        days: { type: 'integer', default: 7 },
                        limit: { type: 'integer', default: 10 },
                    },
                },
            },
            handler: async (params: QueryAnalyticsParams, _ctx: ToolContext): Promise<ToolResult> => {
                const start = Date.now();
                if (!this.analytics) return ToolRegistryService.fail('AnalyticsService 不可用', Date.now() - start);
                try {
                    let data: unknown;
                    if (params.metric === 'ranking') {
                        data = await this.analytics.getRanking('content', params.limit || 10);
                    } else if (params.metric === 'platform_distribution') {
                        data = await this.analytics.getPlatformDistribution();
                    } else {
                        data = await this.analytics.getTrends(params.days || 7);
                    }
                    return ToolRegistryService.ok(data, Date.now() - start);
                } catch (err) {
                    return ToolRegistryService.fail((err as Error).message, Date.now() - start);
                }
            },
        };
    }

    private queryAiHistory(): ToolDefinition<QueryAiHistoryParams> {
        return {
            metadata: {
                name: 'query_ai_history',
                description: '查询AI生成任务历史，可按类型/状态过滤。用于"我生成过什么""AI任务进度""失败任务"等场景',
                category: 'query', riskLevel: 'low', version: '1.0.0',
                returnsDescription: 'AI任务列表（id/类型/状态/创建时间/结果）',
                paramsSchema: {
                    type: 'object',
                    properties: {
                        limit: { type: 'integer', default: 20 },
                        taskType: { type: 'string' },
                        status: { type: 'string' },
                    },
                },
            },
            handler: async (params: QueryAiHistoryParams, ctx: ToolContext): Promise<ToolResult> => {
                const start = Date.now();
                if (!this.aiTaskRepo) {
                    return ToolRegistryService.fail('AI任务仓库不可用', Date.now() - start, '前往 /ai-studio/history 查看');
                }
                try {
                    const where: Record<string, unknown> = { userId: ctx.userId };
                    if (params.taskType) where.taskType = params.taskType;
                    if (params.status) where.status = params.status;
                    const items = await this.aiTaskRepo.find({
                        where, order: { createdAt: 'DESC' }, take: params.limit || 20,
                    });
                    return ToolRegistryService.ok({ items, total: items.length }, Date.now() - start);
                } catch (err) {
                    return ToolRegistryService.fail((err as Error).message, Date.now() - start);
                }
            },
        };
    }

    private queryCustomerProfile(): ToolDefinition<QueryCustomerProfileParams> {
        return {
            metadata: {
                name: 'query_customer_profile',
                description: '查询客户画像，包括基本信息/互动历史/标签。用于"这个客户是谁""客户详情"等场景',
                category: 'query', riskLevel: 'low', version: '1.0.0',
                returnsDescription: '客户画像（基本信息/最近互动/意向评分/标签）',
                paramsSchema: {
                    type: 'object',
                    properties: { leadId: { type: 'string', description: '线索ID' } },
                    required: ['leadId'],
                },
            },
            handler: async (params: QueryCustomerProfileParams, _ctx: ToolContext): Promise<ToolResult> => {
                const start = Date.now();
                if (!this.leadEngine) return ToolRegistryService.fail('LeadEngineService 不可用', Date.now() - start);
                try {
                    const lead = await this.leadEngine.findAll({ leadId: params.leadId, limit: 1 });
                    const item = lead?.items?.[0];
                    if (!item) return ToolRegistryService.fail('客户不存在', Date.now() - start);
                    return ToolRegistryService.ok({ profile: item }, Date.now() - start);
                } catch (err) {
                    return ToolRegistryService.fail((err as Error).message, Date.now() - start);
                }
            },
        };
    }
}
