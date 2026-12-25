import { Injectable, Logger, Inject, forwardRef } from '@nestjs/common';
import { ApiKeysService } from '../../api-keys/api-keys.service';
import { ChatProxyDto } from '../dto/chat-proxy.dto';
import { buildSystemPromptPart1 } from '../utils/system-prompt-part1';
import { buildSystemPromptPart2 } from '../utils/system-prompt-part2';
import { buildSystemPromptPart3 } from '../utils/system-prompt-part3';
import { buildSystemPromptPart4 } from '../utils/system-prompt-part4';
import { buildSystemPromptPart5 } from '../utils/system-prompt-part5';
import { buildPageContextSection } from '../utils/page-context-builder';

/**
 * 规范化后的上下文类型。
 *
 * 设计意图：
 *   前端可能通过两种结构传入上下文——新版嵌套结构（page/user/system 三段式）
 *   或旧版扁平结构（currentPage/userRole/apiKeysStatus 等顶层字段）。
 *   本类型统一两种来源，避免下游 builder 方法处理多形态输入。
 */
export interface NormalizedContext {
    currentPage: string;
    pageTitle: string;
    pageIntent: string;
    dataSummary: string;
    userRole: string;
    userDisplayName: string;
    userId: string;
    urlParams: string;
    apiKeysStatus: Record<string, { configured: boolean; provider: string }>;
    systemConfigSummary: string;
    boundAccountCount: number;
    contentCount: number;
    hasActiveCollectionTasks: boolean;
    hasScheduledPublishes: boolean;
    leadCount: number;
    customerServiceOpenCount: number;
    followUpTodayCount: number;
    assetCount: number;
    topicCount: number;
    aiTaskActiveCount: number;
    teamMemberCount: number;
    dashboardSummary: string;
}

/**
 * 系统提示词构建子服务
 *
 * 职责：
 *   - 将前端传入的 ChatProxyDto.context 规范化为 NormalizedContext（兼容新旧两种结构）
 *   - 当上下文未携带 apiKeysStatus 时，回退到 ApiKeysService 实时查询
 *   - 构建 3 个运行时段落：API Key 状态、用户上下文、页面/系统全量状态
 *   - 组装 5 个静态部分（来自 utils/system-prompt-part1..5.ts）+ 3 个动态段落，生成完整系统提示词
 *
 * 设计意图：
 *   原 ChatProxyService.buildSystemPrompt 方法承担了 800+ 行的提示词构建职责，
 *   违反"单文件不超过 300 行"的工程规范。本服务通过"静态文本外置 + 动态段落内聚"的方式
 *   实现职责拆分：静态文本作为纯函数 utils 模块，动态段落作为本 Service 的私有方法，
 *   主 ChatProxyService 仅负责流式生成与 API Key 管理。
 *
 * 依赖关系：
 *   - 依赖 ApiKeysService（forwardRef 注入，因 ApiKeysModule 与 ChatProxyModule 存在循环依赖）
 *   - 被 ChatProxyService 注入并委托调用
 */
@Injectable()
export class ChatProxyPromptService {
    private readonly logger = new Logger(ChatProxyPromptService.name);

    constructor(
        @Inject(forwardRef(() => ApiKeysService))
        private readonly apiKeysService: ApiKeysService,
    ) { }

    /**
     * 查询所有 AI 提供商的 API Key 配置状态。
     *
     * 设计意图：
     *   原方法位于 ChatProxyService，为保持 public API 兼容，ChatProxyService.getApiKeysStatus
     *   会委托调用本方法。本方法是真正的实现源头。
     *
     * 容错策略：
     *   查询失败时返回空对象，让 buildApiStatusSection 显示"全部未配置"，
     *   避免因密钥状态查询失败而阻断整个对话流程。
     */
    async getApiKeysStatus(): Promise<Record<string, { configured: boolean; provider: string }>> {
        try {
            const allKeys = await this.apiKeysService.loadAllKeys();
            const status: Record<string, { configured: boolean; provider: string }> = {};
            const providers = ['deepseek', 'kling', 'jimeng', 'tongyi_wanxiang', 'mimo', 'coze'];
            const providerNames: Record<string, string> = {
                deepseek: 'DeepSeek',
                kling: '可灵Kling',
                jimeng: '即梦Jimeng',
                tongyi_wanxiang: '通义万相',
                mimo: 'MiMo',
                coze: 'Coze',
            };
            for (const p of providers) {
                const has = allKeys.some((k) => k.provider === p && k.isActive);
                status[p] = { configured: has, provider: providerNames[p] || p };
            }
            return status;
        } catch {
            this.logger.warn('查询 API Keys 状态失败，返回空对象');
            return {};
        }
    }

    /**
     * 构建完整的系统提示词。
     *
     * 执行流程：
     *   1. normalizeContext：将前端上下文（可能是嵌套或扁平结构）规范化为 NormalizedContext
     *   2. 若 ctx.apiKeysStatus 为空，回退到 getApiKeysStatus() 实时查询
     *   3. 构建 3 个动态段落：apiStatusSection / userContextSection / pageContextSection
     *   4. 拼接 5 个静态部分 + 3 个动态段落，返回完整提示词
     *
     * @param context 前端传入的 ChatProxyDto.context，可选
     * @returns 完整的系统提示词字符串
     */
    async buildSystemPrompt(context?: ChatProxyDto['context']): Promise<string> {
        const ctx = this.normalizeContext(context);

        let apiKeysStatus = ctx.apiKeysStatus;
        if (!apiKeysStatus || Object.keys(apiKeysStatus).length === 0) {
            apiKeysStatus = await this.getApiKeysStatus();
        }

        const apiStatusSection = this.buildApiStatusSection(apiKeysStatus);
        const userContextSection = this.buildUserContextSection(ctx);
        const pageContextSection = buildPageContextSection(ctx);

        return (
            buildSystemPromptPart1(apiStatusSection) +
            buildSystemPromptPart2(userContextSection, pageContextSection) +
            buildSystemPromptPart3() +
            buildSystemPromptPart4() +
            buildSystemPromptPart5()
        );
    }

    /**
     * 将前端传入的上下文规范化为统一结构。
     *
     * 兼容性说明：
     *   - 新版结构：context.page / context.user / context.system 三段式嵌套
     *   - 旧版结构：context.currentPage / context.userRole / context.apiKeysStatus 等顶层字段
     *   - 优先读取新版结构，缺失时回退到旧版结构，再缺失时使用默认值
     */
    private normalizeContext(context?: ChatProxyDto['context']): NormalizedContext {
        const c = context;
        const sys = c?.system;

        return {
            currentPage: c?.page?.currentPage || c?.currentPage || '',
            pageTitle: c?.page?.pageTitle || c?.pageTitle || '',
            pageIntent: c?.page?.pageIntent || '',
            dataSummary: c?.page?.dataSummary || '',
            userRole: c?.user?.userRole || c?.userRole || '',
            userDisplayName: c?.user?.userDisplayName || c?.userDisplayName || '',
            userId: c?.user?.userId || '',
            urlParams: c?.page?.urlParams || c?.urlParams || '',
            apiKeysStatus: sys?.apiKeysStatus || c?.apiKeysStatus || {},
            systemConfigSummary: sys?.systemConfigSummary || '',
            boundAccountCount: sys?.boundAccountCount ?? 0,
            contentCount: sys?.contentCount ?? 0,
            hasActiveCollectionTasks: sys?.hasActiveCollectionTasks ?? false,
            hasScheduledPublishes: sys?.hasScheduledPublishes ?? false,
            leadCount: sys?.leadCount ?? 0,
            customerServiceOpenCount: sys?.customerServiceOpenCount ?? 0,
            followUpTodayCount: sys?.followUpTodayCount ?? 0,
            assetCount: sys?.assetCount ?? 0,
            topicCount: sys?.topicCount ?? 0,
            aiTaskActiveCount: sys?.aiTaskActiveCount ?? 0,
            teamMemberCount: sys?.teamMemberCount ?? 0,
            dashboardSummary: sys?.dashboardSummary || '',
        };
    }

    /**
     * 构建 API Key 配置状态段落（对应系统提示词 2.4 节）。
     *
     * 设计意图：
     *   将运行时的 apiKeysStatus 转换为易读的 Markdown 列表，
     *   并对未配置项追加 [警告] 段落，引导助手主动提醒用户补齐密钥。
     */
    private buildApiStatusSection(apiKeysStatus: Record<string, { configured: boolean; provider: string }>): string {
        const providers = ['deepseek', 'kling', 'jimeng', 'tongyi_wanxiang', 'mimo', 'coze'];
        const configured: string[] = [];
        const unconfigured: string[] = [];

        for (const p of providers) {
            const info = apiKeysStatus[p];
            const label = info?.provider || p;
            if (info?.configured) {
                configured.push(`  [已配置] ${label}：已配置`);
            } else {
                unconfigured.push(`  [未配置] ${label}：未配置`);
            }
        }

        const hasUnconfigured = unconfigured.length > 0;
        const warning = hasUnconfigured
            ? `\n[警告] 存在未配置的API Key！以下功能将不可用或降级运行，请引导用户去 /settings/api-keys 补充配置：\n${unconfigured.join('\n')}`
            : '';

        return `### 2.4 当前API Key配置状态（实时）
${configured.join('\n')}
${unconfigured.join('\n')}
${warning}`;
    }

    /**
     * 构建用户实时上下文段落。
     *
     * 设计意图：
     *   让助手根据用户角色调整回复深度——管理员给专业深度分析，普通用户给细致新手引导。
     */
    private buildUserContextSection(ctx: NormalizedContext): string {
        const name = ctx.userDisplayName || '（未登录）';
        const role = ctx.userRole || 'viewer';
        const id = ctx.userId || '';

        return `## 用户实时上下文
- 用户名：${name}
- 角色：${role}
- 用户ID：${id}

> 根据以上用户信息调整你的回复风格：管理员给出更专业的深度分析；普通用户提供更细致的新手引导。`;
    }
}
