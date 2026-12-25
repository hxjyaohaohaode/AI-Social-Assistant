import { Injectable, OnModuleInit, Logger, Optional } from '@nestjs/common';
import { ToolRegistryService } from './tool-registry.service';
import { ToolDefinition, ToolContext, FrontendAction } from './types';
import type {
    PublishServiceLike,
    AssetsServiceLike,
} from './tool-service-likes';

/**
 * 任务工具初始化器（第二批：发布/素材标签/聚类）
 *
 * 设计意图：
 * - schedule_publish 直接调度发布任务（high risk，强制确认）
 * - batch_tag_assets 批量为素材更新标签
 * - create_cluster 通过统一标签将多个素材聚类（无需新表，复用 AssetsService.updateTags）
 *
 * 工具清单：
 * - schedule_publish    调度发布任务（调用 PublishService.schedulePublish）
 * - batch_tag_assets    批量更新素材标签（调用 AssetsService.updateTags 循环）
 * - create_cluster      创建素材聚类（通过统一 cluster:xxx 标签建立关联）
 *
 * 信息时效：截至 2026-07-18
 */
@Injectable()
export class TaskTools2Initializer implements OnModuleInit {
    private readonly logger = new Logger(TaskTools2Initializer.name);

    constructor(
        private readonly registry: ToolRegistryService,
        @Optional() private readonly publish?: PublishServiceLike,
        @Optional() private readonly assets?: AssetsServiceLike,
    ) { }

    async onModuleInit(): Promise<void> {
        const tools = [
            this.schedulePublish(),
            this.batchTagAssets(),
            this.createCluster(),
        ];
        this.registry.registerAll(tools);
        this.logger.log(`注册 ${tools.length} 个任务工具（第二批：发布/标签/聚类）`);
    }

    /** 工具5：调度发布任务 */
    private schedulePublish(): ToolDefinition {
        return {
            metadata: {
                name: 'schedule_publish',
                description: '调度内容到指定平台账号发布（可立即或定时）。调用 PublishService.schedulePublish，将触发内容审核与发布流程',
                category: 'task', riskLevel: 'high', version: '1.0.0',
                requiresConfirmation: true, maxRetries: 1,
                returnsDescription: '发布任务对象（含 id/status/scheduledAt）',
                paramsSchema: {
                    type: 'object',
                    required: ['contentId', 'platform', 'accountId'],
                    properties: {
                        contentId: { type: 'string', description: '要发布的内容 ID（必填）' },
                        platform: { type: 'string', enum: ['douyin', 'xiaohongshu', 'wechat_channel'], description: '目标平台（必填）' },
                        accountId: { type: 'string', description: '绑定的账号 ID（必填）' },
                        scheduledAt: { type: 'string', description: '计划发布时间（ISO 8601），不填表示立即发布' },
                    },
                },
            },
            handler: async (params: Record<string, unknown>, ctx: ToolContext) => {
                ToolRegistryService.assertContext(ctx);
                if (!this.publish) {
                    return ToolRegistryService.fail('PublishService 不可用', 0, '请前往「矩阵 → 发布管理」页面手动调度');
                }
                const start = Date.now();
                try {
                    const { contentId, platform, accountId, scheduledAt } = params;
                    const when = scheduledAt ? new Date(scheduledAt as string) : undefined;
                    const record = await this.publish.schedulePublish(
                        contentId, platform, accountId, ctx.userId, when,
                    );
                    const action: FrontendAction = {
                        type: 'navigate',
                        target: '/matrix/publish',
                        message: `发布任务已创建（${platform}）`,
                        level: 'success',
                    };
                    return ToolRegistryService.ok(
                        {
                            id: record?.id,
                            status: record?.status || 'scheduled',
                            scheduledAt: record?.scheduledAt || when?.toISOString() || 'immediate',
                        },
                        Date.now() - start, true, action,
                    );
                } catch (err) {
                    return ToolRegistryService.fail(
                        `调度发布失败: ${(err as Error).message}`,
                        Date.now() - start,
                        '建议前往「矩阵 → 发布管理」页面查看可发布内容并手动调度',
                    );
                }
            },
        };
    }

    /** 工具6：批量更新素材标签 */
    private batchTagAssets(): ToolDefinition {
        return {
            metadata: {
                name: 'batch_tag_assets',
                description: '批量为多个素材更新标签（覆盖式）。调用 AssetsService.updateTags 循环执行',
                category: 'task', riskLevel: 'medium', version: '1.0.0',
                requiresConfirmation: true, maxRetries: 1,
                returnsDescription: '批量更新结果（成功/失败计数 + 失败明细）',
                paramsSchema: {
                    type: 'object',
                    required: ['assetIds', 'tags'],
                    properties: {
                        assetIds: { type: 'array', items: { type: 'string' }, description: '素材 ID 列表（必填）' },
                        tags: { type: 'array', items: { type: 'string' }, description: '新标签列表（必填，覆盖原标签）' },
                    },
                },
            },
            handler: async (params: Record<string, unknown>, ctx: ToolContext) => {
                ToolRegistryService.assertContext(ctx);
                if (!this.assets) {
                    return ToolRegistryService.fail('AssetsService 不可用', 0, '请前往「素材库」页面手动编辑标签');
                }
                const start = Date.now();
                const assetIds = (params.assetIds as string[]) || [];
                const tags = (params.tags as string[]) || [];
                if (assetIds.length === 0) {
                    return ToolRegistryService.fail('assetIds 不能为空', 0, '请至少提供一个素材 ID');
                }
                const succeeded: string[] = [];
                const failed: Array<{ id: string; error: string }> = [];
                for (const id of assetIds) {
                    try {
                        await this.assets.updateTags(id, tags);
                        succeeded.push(id);
                    } catch (err) {
                        failed.push({ id, error: (err as Error).message });
                    }
                }
                const action: FrontendAction = {
                    type: 'navigate',
                    target: '/assets/list',
                    message: `批量标签更新完成：成功 ${succeeded.length}/${assetIds.length}`,
                    level: failed.length > 0 ? 'warning' : 'success',
                };
                return ToolRegistryService.ok(
                    { total: assetIds.length, succeeded: succeeded.length, failed: failed.length, failedDetails: failed },
                    Date.now() - start, true, action,
                );
            },
        };
    }

    /** 工具7：创建素材聚类（通过统一标签建立关联关系） */
    private createCluster(): ToolDefinition {
        return {
            metadata: {
                name: 'create_cluster',
                description: '创建素材聚类关系：将多个素材通过统一的 cluster:xxx 标签建立关联（同一IP人物的不同角度/动作等）',
                category: 'task', riskLevel: 'medium', version: '1.0.0',
                requiresConfirmation: true, maxRetries: 1,
                returnsDescription: '聚类创建结果（clusterName/成员数/标签）',
                paramsSchema: {
                    type: 'object',
                    required: ['clusterName', 'assetIds'],
                    properties: {
                        clusterName: { type: 'string', description: '聚类名称（如"小虎子-跑步系列"）' },
                        assetIds: { type: 'array', items: { type: 'string' }, description: '要加入聚类的素材 ID 列表' },
                        clusterType: { type: 'string', enum: ['character', 'scene', 'action', 'emotion', 'brand', 'custom'], default: 'custom', description: '聚类类型' },
                    },
                },
            },
            handler: async (params: Record<string, unknown>, ctx: ToolContext) => {
                ToolRegistryService.assertContext(ctx);
                if (!this.assets) {
                    return ToolRegistryService.fail('AssetsService 不可用', 0, '请前往「素材库」页面手动管理聚类');
                }
                const start = Date.now();
                const clusterName = params.clusterName as string;
                const assetIds = (params.assetIds as string[]) || [];
                const clusterType = (params.clusterType as string) || 'custom';
                if (assetIds.length === 0) {
                    return ToolRegistryService.fail('assetIds 不能为空', 0, '请至少提供一个素材 ID');
                }
                // 通过追加 cluster:xxx 标签建立关联（保留原标签）
                const clusterTag = `cluster:${clusterType}:${clusterName}`;
                const succeeded: string[] = [];
                const failed: Array<{ id: string; error: string }> = [];
                for (const id of assetIds) {
                    try {
                        // 先读后写：保留原标签，避免覆盖
                        // 先取 tags 引用：Array.isArray 类型守卫只能在同名变量上生效
                        const existing = await this.assets.getAssetById?.(id);
                        const existingTagsField = existing?.tags;
                        const existingTags: string[] = Array.isArray(existingTagsField) ? existingTagsField : [];
                        const merged = Array.from(new Set([...existingTags, clusterTag]));
                        await this.assets.updateTags(id, merged);
                        succeeded.push(id);
                    } catch (err) {
                        failed.push({ id, error: (err as Error).message });
                    }
                }
                const action: FrontendAction = {
                    type: 'navigate',
                    target: '/assets/clusters',
                    message: `聚类「${clusterName}」已创建（${succeeded.length} 个素材）`,
                    level: failed.length > 0 ? 'warning' : 'success',
                };
                return ToolRegistryService.ok(
                    {
                        clusterName,
                        clusterType,
                        clusterTag,
                        memberCount: succeeded.length,
                        total: assetIds.length,
                        failed: failed.length,
                        failedDetails: failed,
                    },
                    Date.now() - start, true, action,
                );
            },
        };
    }
}
