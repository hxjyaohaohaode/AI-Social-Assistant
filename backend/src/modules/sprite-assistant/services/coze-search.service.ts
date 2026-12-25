import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import {
    SearchResult,
    CozePlatform,
    MultiPlatformSearchResult,
    UpdateCozeConfigDto,
    CozeConfigResponseDto,
} from '../dto/coze-search.dto';
import { CozeSearchConfigService } from './coze-search-config.service';
import { CozeSearchExecutorService } from './coze-search-executor.service';
import { CozeSearchParserService } from './coze-search-parser.service';

/**
 * Coze 搜索服务主入口（协调器）
 *
 * 职责：作为 SpriteAssistantModule 对外的统一入口，对外保持原有 public API 不变，
 *      内部将不同业务子域委托给对应的子 Service。
 *
 * 拆分背景：原 coze-search.service.ts 单文件达 678 行，超过项目规范 300 行上限。
 * 拆分方案：
 *   - CozeSearchConfigService   → 配置管理、加解密、Token/Workflow ID 解析
 *   - CozeSearchExecutorService → Coze 工作流执行、重试控制、错误分类
 *   - CozeSearchParserService   → 搜索结果归一化、关键词校验
 *
 * Controller 无需修改：所有 public 方法签名保持不变，仅内部实现改为委托调用。
 *
 * 信息来源：Coze 官方文档 https://docs.coze.cn/developer_guides/workflow_run
 *           - POST https://api.coze.cn/v1/workflow/run
 *           - 请求体: { workflow_id, parameters, is_async: false }
 *           - 响应: { code: 0, data: "...", debug_url, msg, cost, token }
 *
 * 迁移说明（2026-07-18）：
 *   - 由原 backend/src/modules/coze/coze.service.ts 迁移而来
 *   - 类名由 CozeService 改为 CozeSearchService，避免与 collection 模块可能存在的同名服务冲突
 *   - 所有静态常量与实例方法保持原实现不变
 */
@Injectable()
export class CozeSearchService {
    private readonly logger = new Logger(CozeSearchService.name);

    constructor(
        private readonly configService: CozeSearchConfigService,
        private readonly executorService: CozeSearchExecutorService,
        private readonly parserService: CozeSearchParserService,
    ) { }

    // -------------------- 配置管理（委托给 ConfigService） --------------------

    /**
     * 获取配置（脱敏后返回前端）
     */
    async getConfigForClient(): Promise<CozeConfigResponseDto> {
        return this.configService.getConfigForClient();
    }

    /**
     * 更新配置
     */
    async updateConfig(dto: UpdateCozeConfigDto): Promise<CozeConfigResponseDto> {
        return this.configService.updateConfig(dto);
    }

    // -------------------- 连通性测试 --------------------

    /**
     * 测试 Coze 连通性
     * 策略：调用小红书工作流（如已配置）执行一次空查询，验证 token 与工作流可达性
     * 退化策略：未配置任何工作流时，仅校验 token 非空（无法真正验证）
     */
    async testConnection(): Promise<{
        success: boolean;
        message: string;
        details?: Record<string, unknown>;
    }> {
        const token = await this.configService.resolveApiToken();
        if (!token) {
            return {
                success: false,
                message: '未配置 Coze API Token，请先在设置页填写',
            };
        }

        const xhsWorkflowId = await this.configService.resolveWorkflowId('xiaohongshu');
        if (!xhsWorkflowId) {
            // 无工作流时仅校验 token 格式（Coze PAT 通常以 pat_ 开头）
            const tokenValid = token.startsWith('pat_') || token.startsWith('oauth_');
            return {
                success: tokenValid,
                message: tokenValid
                    ? 'Token 格式校验通过（未配置工作流，无法执行真实调用）'
                    : 'Token 格式异常，Coze PAT 通常以 pat_ 开头',
            };
        }

        try {
            const result = await this.executorService.executeWorkflowWithRetry(xhsWorkflowId, {
                query: 'connectivity_test',
            });
            return {
                success: true,
                message: 'Coze 连通性测试成功',
                details: {
                    debugUrl: result.debugUrl,
                    cost: result.cost,
                },
            };
        } catch (error) {
            return {
                success: false,
                message: `连通性测试失败: ${(error as Error).message}`,
            };
        }
    }

    // -------------------- 平台搜索 --------------------

    /**
     * 小红书搜索（必走 Coze）
     */
    async searchXiaohongshu(query: string, limit = 20): Promise<SearchResult[]> {
        this.parserService.validateQuery(query);
        const workflowId = await this.configService.resolveWorkflowId('xiaohongshu');
        if (!workflowId) {
            throw new BadRequestException(
                '未配置小红书 Coze 工作流 ID，请在设置页配置',
            );
        }
        return this.executeSearch(workflowId, 'xiaohongshu', query, limit);
    }

    /**
     * 抖音搜索（走 Coze）
     */
    async searchDouyin(query: string, limit = 20): Promise<SearchResult[]> {
        this.parserService.validateQuery(query);
        const workflowId = await this.configService.resolveWorkflowId('douyin');
        if (!workflowId) {
            throw new BadRequestException(
                '未配置抖音 Coze 工作流 ID，请在设置页配置',
            );
        }
        return this.executeSearch(workflowId, 'douyin', query, limit);
    }

    /**
     * 网络热点搜索（走 Coze）
     */
    async searchWebHotspot(query: string, limit = 20): Promise<SearchResult[]> {
        this.parserService.validateQuery(query);
        const workflowId = await this.configService.resolveWorkflowId('web');
        if (!workflowId) {
            throw new BadRequestException(
                '未配置网络热点 Coze 工作流 ID，请在设置页配置',
            );
        }
        return this.executeSearch(workflowId, 'web', query, limit);
    }

    /**
     * 多平台并行搜索
     *
     * 设计要点：
     *   - 使用 Promise.allSettled 而非 Promise.all，保证单平台失败不阻塞其他平台
     *   - 失败平台返回空数组并在日志中记录，前端通过 errors 字段感知失败
     *   - 返回结果始终包含所有请求平台（即使为空数组），便于前端按平台分组渲染
     */
    async multiPlatformSearch(
        query: string,
        platforms: CozePlatform[],
        limit = 20,
    ): Promise<{
        results: MultiPlatformSearchResult;
        errors: Partial<Record<CozePlatform, string>>;
    }> {
        this.parserService.validateQuery(query);
        if (!platforms || platforms.length === 0) {
            throw new BadRequestException('至少选择一个搜索平台');
        }

        const tasks = platforms.map(async (platform) => {
            try {
                const items = await this.searchByPlatform(platform, query, limit);
                return { platform, items, error: null as string | null };
            } catch (error) {
                const msg = (error as Error).message;
                this.logger.warn(`平台 ${platform} 搜索失败: ${msg}`);
                return { platform, items: [] as SearchResult[], error: msg };
            }
        });

        const settled = await Promise.all(tasks);

        const results = {} as MultiPlatformSearchResult;
        const errors: Partial<Record<CozePlatform, string>> = {};
        for (const { platform, items, error } of settled) {
            results[platform] = items;
            if (error) errors[platform] = error;
        }
        return { results, errors };
    }

    /**
     * 平台分发器
     */
    private async searchByPlatform(
        platform: CozePlatform,
        query: string,
        limit: number,
    ): Promise<SearchResult[]> {
        switch (platform) {
            case 'xiaohongshu':
                return this.searchXiaohongshu(query, limit);
            case 'douyin':
                return this.searchDouyin(query, limit);
            case 'web':
                return this.searchWebHotspot(query, limit);
            default:
                throw new BadRequestException(`不支持的平台: ${platform}`);
        }
    }

    /**
     * 执行单平台搜索工作流并归一化结果
     */
    private async executeSearch(
        workflowId: string,
        platform: CozePlatform,
        query: string,
        limit: number,
    ): Promise<SearchResult[]> {
        const result = await this.executorService.executeWorkflowWithRetry(workflowId, {
            query,
            limit,
            platform,
        });
        return this.parserService.normalizeSearchResults(result.data, platform);
    }
}
