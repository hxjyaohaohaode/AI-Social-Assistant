import { Injectable, OnModuleInit, Logger, Optional } from '@nestjs/common';
import { ToolRegistryService } from './tool-registry.service';
import { ToolDefinition, ToolResult, ToolContext } from './types';
import type {
    TopicPlannerServiceLike,
    ContentServiceLike,
    LeadEngineServiceLike,
    AnalyticsServiceLike,
    AssetsServiceLike,
    QueryTopicsParams,
    QueryContentsParams,
    QueryLeadsParams,
    QueryDashboardParams,
    QueryAssetsParams,
} from './tool-service-likes';

/**
 * 查询工具初始化器（第一批：选题/内容/线索/看板/素材）
 * 真实调用业务 Service，业务不可用时返回 fallback 提示
 * 信息时效：截至 2026-07-18
 */
@Injectable()
export class QueryToolsInitializer implements OnModuleInit {
    private readonly logger = new Logger(QueryToolsInitializer.name);

    constructor(
        private readonly registry: ToolRegistryService,
        @Optional() private readonly topicPlanner?: TopicPlannerServiceLike,
        @Optional() private readonly content?: ContentServiceLike,
        @Optional() private readonly leadEngine?: LeadEngineServiceLike,
        @Optional() private readonly analytics?: AnalyticsServiceLike,
        @Optional() private readonly assets?: AssetsServiceLike,
    ) { }

    async onModuleInit(): Promise<void> {
        const tools = [
            this.queryTopics(),
            this.queryContents(),
            this.queryLeads(),
            this.queryDashboard(),
            this.queryAssets(),
        ];
        this.registry.registerAll(tools);
        this.logger.log(`注册 ${tools.length} 个查询工具（第一批）`);
    }

    private queryTopics(): ToolDefinition<QueryTopicsParams> {
        return {
            metadata: {
                name: 'query_topics',
                description: '查询选题列表，可按状态/关键词/平台过滤。用于"最近有什么选题""待审核的选题"等场景',
                category: 'query', riskLevel: 'low', version: '1.0.0',
                returnsDescription: '选题列表（id/标题/状态/平台/创建时间）',
                paramsSchema: {
                    type: 'object',
                    properties: {
                        limit: { type: 'integer', default: 20, description: '返回数量' },
                        status: { type: 'string', description: '状态过滤' },
                        keyword: { type: 'string', description: '标题关键词' },
                    },
                },
            },
            handler: async (params: QueryTopicsParams, ctx: ToolContext): Promise<ToolResult> => {
                const start = Date.now();
                if (!this.topicPlanner) {
                    return ToolRegistryService.fail('TopicPlannerService 不可用', Date.now() - start, '可前往 /topic-planner 查看');
                }
                try {
                    const result = await this.topicPlanner.list(ctx.userId, {
                        limit: params.limit || 20, status: params.status, keyword: params.keyword,
                    });
                    return ToolRegistryService.ok(result, Date.now() - start);
                } catch (err) {
                    return ToolRegistryService.fail((err as Error).message, Date.now() - start);
                }
            },
        };
    }

    private queryContents(): ToolDefinition<QueryContentsParams> {
        return {
            metadata: {
                name: 'query_contents',
                description: '查询内容列表，可按状态/类型/平台过滤。用于"我的内容""草稿""已发布内容"等场景',
                category: 'query', riskLevel: 'low', version: '1.0.0',
                returnsDescription: '内容列表（id/标题/状态/平台/数据指标）',
                paramsSchema: {
                    type: 'object',
                    properties: {
                        page: { type: 'integer', default: 1 },
                        limit: { type: 'integer', default: 20 },
                        status: { type: 'string' },
                        type: { type: 'string' },
                        platform: { type: 'string' },
                    },
                },
            },
            handler: async (params: QueryContentsParams, _ctx: ToolContext): Promise<ToolResult> => {
                const start = Date.now();
                if (!this.content) return ToolRegistryService.fail('ContentService 不可用', Date.now() - start);
                try {
                    const result = await this.content.findAll(
                        params.page || 1, params.limit || 20,
                        { status: params.status, type: params.type, platform: params.platform },
                    );
                    return ToolRegistryService.ok(result, Date.now() - start);
                } catch (err) {
                    return ToolRegistryService.fail((err as Error).message, Date.now() - start);
                }
            },
        };
    }

    private queryLeads(): ToolDefinition<QueryLeadsParams> {
        return {
            metadata: {
                name: 'query_leads',
                description: '查询线索列表，可按评分/状态/平台过滤。用于"高意向线索""未处理线索"等场景',
                category: 'query', riskLevel: 'low', version: '1.0.0',
                returnsDescription: '线索列表（id/用户信息/评分/状态/来源）',
                paramsSchema: {
                    type: 'object',
                    properties: {
                        page: { type: 'integer', default: 1 },
                        limit: { type: 'integer', default: 20 },
                        platform: { type: 'string' },
                        minScore: { type: 'integer' },
                        status: { type: 'string' },
                    },
                },
            },
            handler: async (params: QueryLeadsParams, _ctx: ToolContext): Promise<ToolResult> => {
                const start = Date.now();
                if (!this.leadEngine) return ToolRegistryService.fail('LeadEngineService 不可用', Date.now() - start);
                try {
                    const result = await this.leadEngine.findAll({
                        page: params.page || 1, limit: params.limit || 20,
                        platform: params.platform, minScore: params.minScore, status: params.status,
                    });
                    return ToolRegistryService.ok(result, Date.now() - start);
                } catch (err) {
                    return ToolRegistryService.fail((err as Error).message, Date.now() - start);
                }
            },
        };
    }

    private queryDashboard(): ToolDefinition<QueryDashboardParams> {
        return {
            metadata: {
                name: 'query_dashboard',
                description: '查询数据看板，返回粉丝/播放/互动/发布等核心指标。用于"今天数据怎么样""看板概况"等场景',
                category: 'query', riskLevel: 'low', version: '1.0.0',
                returnsDescription: '看板数据（粉丝总数/播放量/互动量/发布数/异常告警）',
                paramsSchema: { type: 'object', properties: {} },
            },
            handler: async (_params: QueryDashboardParams, _ctx: ToolContext): Promise<ToolResult> => {
                const start = Date.now();
                if (!this.analytics) return ToolRegistryService.fail('AnalyticsService 不可用', Date.now() - start);
                try {
                    const [overview, anomalies, health] = await Promise.all([
                        this.analytics.getOverview().catch(() => null),
                        this.analytics.getAnomalies(7, 0.3).catch(() => []),
                        this.analytics.getAccountHealth().catch(() => null),
                    ]);
                    return ToolRegistryService.ok({ overview, anomalies, health }, Date.now() - start);
                } catch (err) {
                    return ToolRegistryService.fail((err as Error).message, Date.now() - start);
                }
            },
        };
    }

    private queryAssets(): ToolDefinition<QueryAssetsParams> {
        return {
            metadata: {
                name: 'query_assets',
                description: '查询素材库，可按类型/关键词过滤。用于"我有什么素材""找图片""找视频"等场景',
                category: 'query', riskLevel: 'low', version: '1.0.0',
                returnsDescription: '素材列表（id/文件名/类型/大小/标签）',
                paramsSchema: {
                    type: 'object',
                    properties: {
                        page: { type: 'integer', default: 1 },
                        limit: { type: 'integer', default: 20 },
                        keyword: { type: 'string' },
                        type: { type: 'string' },
                    },
                },
            },
            handler: async (params: QueryAssetsParams, _ctx: ToolContext): Promise<ToolResult> => {
                const start = Date.now();
                if (!this.assets) return ToolRegistryService.fail('AssetsService 不可用', Date.now() - start);
                try {
                    if (params.keyword) {
                        const result = await this.assets.search(params.keyword, params.page || 1, params.limit || 20);
                        return ToolRegistryService.ok(result, Date.now() - start);
                    }
                    const result = await this.assets.findAll(params.page || 1, params.limit || 20, { type: params.type });
                    return ToolRegistryService.ok(result, Date.now() - start);
                } catch (err) {
                    return ToolRegistryService.fail((err as Error).message, Date.now() - start);
                }
            },
        };
    }
}
