import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import {
    ToolDefinition,
    ToolMetadata,
    ToolCategory,
    ToolHandler,
    ToolContext,
    ToolResult,
    ToolInvocation,
    ToolListItem,
} from './types';

/**
 * 工具注册中心
 *
 * 设计意图：
 * - 全局唯一工具表：所有工具在启动时注册，运行时按名查找
 * - 支持按类别批量获取（用于 LLM 工具选择时缩小候选集）
 * - 支持热插拔：工具可在运行时动态注册（如插件化场景）
 * - 防止重名：同名工具注册时抛错
 *
 * 局限性声明：当前未做工具版本灰度，同名工具会被拒绝注册
 */
@Injectable()
export class ToolRegistryService {
    private readonly logger = new Logger(ToolRegistryService.name);
    /** 工具表：name -> ToolDefinition */
    private readonly tools = new Map<string, ToolDefinition>();
    /** 工具元信息缓存：按类别分组（避免每次调用都遍历全表） */
    private readonly categoryIndex = new Map<ToolCategory, ToolListItem[]>();

    /** 注册单个工具 */
    register<P, R>(definition: ToolDefinition<P, R>): void {
        const name = definition.metadata.name;
        if (this.tools.has(name)) {
            throw new Error(`工具已存在: ${name}，不允许重复注册`);
        }
        // 类型擦除：将泛型 ToolDefinition<P,R> 存储为 ToolDefinition
        this.tools.set(name, definition as unknown as ToolDefinition);
        this.invalidateCategoryIndex(definition.metadata.category);
        this.logger.log(`注册工具: ${name} [${definition.metadata.category}]`);
    }

    /** 批量注册 */
    registerAll(definitions: ToolDefinition[]): void {
        for (const def of definitions) this.register(def);
    }

    /** 是否存在某工具 */
    has(name: string): boolean {
        return this.tools.has(name);
    }

    /** 获取工具完整定义（含 handler） */
    get(name: string): ToolDefinition | null {
        return this.tools.get(name) || null;
    }

    /** 获取工具元信息 */
    getMetadata(name: string): ToolMetadata | null {
        return this.tools.get(name)?.metadata || null;
    }

    /** 按类别列出工具 */
    listByCategory(category: ToolCategory): ToolListItem[] {
        if (!this.categoryIndex.has(category)) {
            const items: ToolListItem[] = [];
            for (const def of this.tools.values()) {
                if (def.metadata.category === category) {
                    items.push(this.toListItem(def.metadata));
                }
            }
            this.categoryIndex.set(category, items);
        }
        return this.categoryIndex.get(category)!;
    }

    /** 列出所有工具 */
    listAll(): ToolListItem[] {
        return Array.from(this.tools.values()).map((d) => this.toListItem(d.metadata));
    }

    /**
     * 按名称批量获取处理器（用于编排引擎批量执行）
     * 若任一工具不存在，抛 BadRequestException
     */
    resolveHandlers(invocations: ToolInvocation[]): Array<{
        invocation: ToolInvocation;
        definition: ToolDefinition;
    }> {
        const resolved: Array<{ invocation: ToolInvocation; definition: ToolDefinition }> = [];
        for (const inv of invocations) {
            const def = this.tools.get(inv.toolName);
            if (!def) {
                throw new BadRequestException(`工具不存在: ${inv.toolName}`);
            }
            resolved.push({ invocation: inv, definition: def });
        }
        return resolved;
    }

    /** 生成喂给 LLM 的工具描述（OpenAI function-calling 格式） */
    toOpenAIToolsSchema(): Array<{
        type: 'function';
        function: {
            name: string;
            description: string;
            parameters: unknown;
        };
    }> {
        return Array.from(this.tools.values()).map((def) => ({
            type: 'function' as const,
            function: {
                name: def.metadata.name,
                description: def.metadata.description,
                parameters: def.metadata.paramsSchema,
            },
        }));
    }

    /** 创建一个简单工具的工厂方法（减少重复样板代码） */
    static createSimpleTool<P, R>(
        metadata: ToolMetadata,
        handler: ToolHandler<P, R>,
    ): ToolDefinition<P, R> {
        return { metadata, handler };
    }

    /** 构造成功结果（统一工具返回格式） */
    static ok<T>(data: T, durationMs: number, sideEffect = false, frontendAction?: ToolResult['frontendAction']): ToolResult<T> {
        return { ok: true, data, durationMs, sideEffect, frontendAction };
    }

    /** 构造失败结果 */
    static fail(error: string, durationMs: number, fallback?: string): ToolResult {
        return { ok: false, error, durationMs, sideEffect: false, fallback };
    }

    private invalidateCategoryIndex(category: ToolCategory): void {
        this.categoryIndex.delete(category);
    }

    private toListItem(meta: ToolMetadata): ToolListItem {
        return {
            name: meta.name,
            description: meta.description,
            category: meta.category,
            riskLevel: meta.riskLevel,
            requiresConfirmation: meta.requiresConfirmation || false,
            version: meta.version,
        };
    }

    /** 校验上下文：确保 userId/traceId 必填 */
    static assertContext(ctx: ToolContext): void {
        if (!ctx.userId) throw new BadRequestException('ToolContext.userId 必填');
        if (!ctx.traceId) throw new BadRequestException('ToolContext.traceId 必填');
        if (!ctx.sessionId) throw new BadRequestException('ToolContext.sessionId 必填');
    }
}
