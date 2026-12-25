import { Injectable, OnModuleInit, Logger } from '@nestjs/common';
import { ToolRegistryService } from './tool-registry.service';
import { ToolDefinition, ToolContext, FrontendAction } from './types';

/**
 * 导航工具初始化器（前端控制 - 通过 FrontendAction 指示前端执行副作用）
 *
 * 设计意图：
 * - 所有 navigate 类工具不修改后端数据，仅向前端返回动作指令
 * - 工具执行极快（<5ms），不需要重试
 * - 前端通过 SSE 收到 frontendAction 后由精灵球组件派发到全局路由总线
 * - 风险等级全部 low，无需用户确认
 *
 * 工具清单：
 * - navigate_to        跳转到指定路由
 * - open_detail        打开详情抽屉/页面（如内容详情、线索详情）
 * - open_settings      打开设置面板（指定 section）
 * - highlight_element  高亮页面元素（引导用户视线）
 * - show_notification  显示通知提示（info/success/warning/error）
 *
 * 信息时效：截至 2026-07-18
 */
@Injectable()
export class NavigationToolsInitializer implements OnModuleInit {
    private readonly logger = new Logger(NavigationToolsInitializer.name);

    constructor(private readonly registry: ToolRegistryService) { }

    async onModuleInit(): Promise<void> {
        const tools = [
            this.navigateTo(),
            this.openDetail(),
            this.openSettings(),
            this.highlightElement(),
            this.showNotification(),
        ];
        this.registry.registerAll(tools);
        this.logger.log(`注册 ${tools.length} 个导航工具`);
    }

    /** 工具1：跳转到指定路由 */
    private navigateTo(): ToolDefinition {
        return {
            metadata: {
                name: 'navigate_to',
                description: '控制前端跳转到指定路由页面。适用于"去看看XX""带我去看选题列表"等场景',
                category: 'navigate', riskLevel: 'low', version: '1.0.0',
                requiresConfirmation: false, maxRetries: 0,
                returnsDescription: '前端动作：navigate + target 路由',
                paramsSchema: {
                    type: 'object',
                    required: ['path'],
                    properties: {
                        path: { type: 'string', description: '目标路由路径（如 /dashboard /content/list /topic-planner）' },
                        query: { type: 'object', description: 'URL query 参数', additionalProperties: { type: 'string' } },
                    },
                },
            },
            handler: async (params: Record<string, unknown>, ctx: ToolContext) => {
                ToolRegistryService.assertContext(ctx);
                const start = Date.now();
                const path = params.path as string;
                const query = (params.query as Record<string, string>) || {};
                const finalPath = Object.keys(query).length > 0
                    ? `${path}?${new URLSearchParams(query).toString()}`
                    : path;
                const action: FrontendAction = {
                    type: 'navigate',
                    target: finalPath,
                    payload: { path, query },
                };
                return ToolRegistryService.ok({ navigated: true, path: finalPath }, Date.now() - start, false, action);
            },
        };
    }

    /** 工具2：打开详情抽屉/页面 */
    private openDetail(): ToolDefinition {
        return {
            metadata: {
                name: 'open_detail',
                description: '打开某个资源的详情抽屉/页面（内容/线索/选题/素材/任务）',
                category: 'navigate', riskLevel: 'low', version: '1.0.0',
                requiresConfirmation: false, maxRetries: 0,
                returnsDescription: '前端动作：open_detail + resourceType + id',
                paramsSchema: {
                    type: 'object',
                    required: ['resourceType', 'id'],
                    properties: {
                        resourceType: { type: 'string', enum: ['content', 'lead', 'topic', 'asset', 'task', 'publish'], description: '资源类型' },
                        id: { type: 'string', description: '资源 ID' },
                        mode: { type: 'string', enum: ['drawer', 'page', 'modal'], default: 'drawer', description: '打开方式' },
                    },
                },
            },
            handler: async (params: Record<string, unknown>, ctx: ToolContext) => {
                ToolRegistryService.assertContext(ctx);
                const start = Date.now();
                const resourceType = params.resourceType as string;
                const id = params.id as string;
                const mode = (params.mode as string) || 'drawer';
                const action: FrontendAction = {
                    type: 'open_detail',
                    target: `${resourceType}:${id}`,
                    payload: { resourceType, id, mode },
                };
                return ToolRegistryService.ok({ opened: true, resourceType, id, mode }, Date.now() - start, false, action);
            },
        };
    }

    /** 工具3：打开设置面板 */
    private openSettings(): ToolDefinition {
        return {
            metadata: {
                name: 'open_settings',
                description: '打开系统设置面板，可指定跳转到某个 section（如 api-keys/account-bind/permissions）',
                category: 'navigate', riskLevel: 'low', version: '1.0.0',
                requiresConfirmation: false, maxRetries: 0,
                returnsDescription: '前端动作：open_settings + section',
                paramsSchema: {
                    type: 'object',
                    properties: {
                        section: {
                            type: 'string',
                            enum: ['api-keys', 'account-bind', 'permissions', 'model-config', 'notifications', 'general', 'audit-log'],
                            description: '设置分区标识',
                            default: 'general',
                        },
                    },
                },
            },
            handler: async (params: Record<string, unknown>, ctx: ToolContext) => {
                ToolRegistryService.assertContext(ctx);
                const start = Date.now();
                const section = (params.section as string) || 'general';
                const action: FrontendAction = {
                    type: 'open_settings',
                    target: `/settings/${section}`,
                    payload: { section },
                };
                return ToolRegistryService.ok({ opened: true, section }, Date.now() - start, false, action);
            },
        };
    }

    /** 工具4：高亮页面元素 */
    private highlightElement(): ToolDefinition {
        return {
            metadata: {
                name: 'highlight_element',
                description: '高亮页面元素以引导用户视线（适用于"教用户怎么操作"场景）',
                category: 'navigate', riskLevel: 'low', version: '1.0.0',
                requiresConfirmation: false, maxRetries: 0,
                returnsDescription: '前端动作：highlight + selector',
                paramsSchema: {
                    type: 'object',
                    required: ['selector'],
                    properties: {
                        selector: { type: 'string', description: 'CSS 选择器（如 #create-content-btn / .statistic-card）' },
                        duration: { type: 'integer', description: '高亮持续时间（毫秒）', default: 3000 },
                        message: { type: 'string', description: '引导提示文字' },
                    },
                },
            },
            handler: async (params: Record<string, unknown>, ctx: ToolContext) => {
                ToolRegistryService.assertContext(ctx);
                const start = Date.now();
                const selector = params.selector as string;
                const duration = (params.duration as number) || 3000;
                const message = (params.message as string) || '';
                const action: FrontendAction = {
                    type: 'highlight',
                    target: selector,
                    message,
                    payload: { selector, duration },
                };
                return ToolRegistryService.ok({ highlighted: true, selector, duration }, Date.now() - start, false, action);
            },
        };
    }

    /** 工具5：显示通知提示 */
    private showNotification(): ToolDefinition {
        return {
            metadata: {
                name: 'show_notification',
                description: '在界面右上角显示通知提示（info/success/warning/error）',
                category: 'navigate', riskLevel: 'low', version: '1.0.0',
                requiresConfirmation: false, maxRetries: 0,
                returnsDescription: '前端动作：notify + message + level',
                paramsSchema: {
                    type: 'object',
                    required: ['message'],
                    properties: {
                        message: { type: 'string', description: '通知文本' },
                        level: { type: 'string', enum: ['info', 'success', 'warning', 'error'], default: 'info' },
                        duration: { type: 'integer', description: '显示时长（毫秒）', default: 4000 },
                    },
                },
            },
            handler: async (params: Record<string, unknown>, ctx: ToolContext) => {
                ToolRegistryService.assertContext(ctx);
                const start = Date.now();
                const message = params.message as string;
                const level = (params.level as 'info' | 'success' | 'warning' | 'error') || 'info';
                const duration = (params.duration as number) || 4000;
                const action: FrontendAction = {
                    type: 'notify',
                    message,
                    level,
                    payload: { duration },
                };
                return ToolRegistryService.ok({ notified: true, message, level }, Date.now() - start, false, action);
            },
        };
    }
}
