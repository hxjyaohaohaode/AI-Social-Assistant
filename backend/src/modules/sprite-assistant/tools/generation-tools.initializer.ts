import { Injectable, OnModuleInit, Logger, Optional } from '@nestjs/common';
import { ToolRegistryService } from './tool-registry.service';
import { ToolDefinition, ToolResult, ToolContext, FrontendAction } from './types';
import type {
    CopywritingServiceLike, ImageGenerationServiceLike, VideoGenerationServiceLike,
    TtsServiceLike, ViralAnalyzerServiceLike, LLMRouterServiceLike,
    GenerateTextParams, GenerateImageParams, GenerateVideoParams,
    GenerateSpeechParams, AnalyzeViralParams, AdaptMultiplatformParams,
} from './tool-service-likes';

/** LLM chat 返回的适配结果类型：仅关心 .content 字段，避免引入 LLMRouterService 内部类型 */
interface LlmChatAdaptationResult {
    content?: string;
    [key: string]: unknown;
}

/**
 * 生成工具初始化器（调用 AI 引擎）
 * 工具：generate_text/image/video/speech + analyze_viral + adapt_multiplatform
 * 设计：@Optional() 注入业务 Service；"Like" 接口规避 DTO 字段差异；自描述元信息供编排决策
 * 信息时效：截至 2026-07-18
 */
@Injectable()
export class GenerationToolsInitializer implements OnModuleInit {
    private readonly logger = new Logger(GenerationToolsInitializer.name);

    constructor(
        private readonly registry: ToolRegistryService,
        @Optional() private readonly copywriting?: CopywritingServiceLike,
        @Optional() private readonly imageGen?: ImageGenerationServiceLike,
        @Optional() private readonly videoGen?: VideoGenerationServiceLike,
        @Optional() private readonly tts?: TtsServiceLike,
        @Optional() private readonly viral?: ViralAnalyzerServiceLike,
        @Optional() private readonly llmRouter?: LLMRouterServiceLike,
    ) { }

    async onModuleInit(): Promise<void> {
        // 类型断言：各工具返回 ToolDefinition<具体Params>，需统一擦除为 ToolDefinition 注册
        // 设计意图：ToolRegistry 持有泛型擦除后的工具表，具体 Params 类型仅在 handler 内部有意义
        const tools = [
            this.generateText(),
            this.generateImage(),
            this.generateVideo(),
            this.generateSpeech(),
            this.analyzeViral(),
            this.adaptMultiplatform(),
        ] as unknown as ToolDefinition[];

        this.registry.registerAll(tools);
        this.logger.log(`注册 ${tools.length} 个生成工具`);
    }

    // ───── 文本生成 ─────
    private generateText(): ToolDefinition<GenerateTextParams> {
        return {
            metadata: {
                name: 'generate_text',
                description: '生成文本内容（选题/文案/脚本/话术）。调用 DeepSeek，支持平台风格与目标受众',
                category: 'generate', riskLevel: 'medium', version: '1.0.0',
                returnsDescription: '生成的文本内容（含平台适配）',
                paramsSchema: {
                    type: 'object',
                    properties: {
                        topic: { type: 'string', description: '主题/关键词' },
                        platform: { type: 'string', enum: ['douyin', 'xiaohongshu', 'wechat_channel'], default: 'douyin' },
                        style: { type: 'string', description: '文案风格：专业/轻松/幽默/励志/叙事/带货/教程' },
                        copyType: { type: 'string', enum: ['topic', 'copywriting', 'script', 'talk'] },
                        hotspotId: { type: 'string' },
                    },
                    required: ['topic'],
                },
            },
            handler: async (params: GenerateTextParams, _ctx: ToolContext): Promise<ToolResult> => {
                const start = Date.now();
                if (!this.copywriting) {
                    return ToolRegistryService.fail(
                        'CopywritingService 不可用', Date.now() - start,
                        '前往 /settings/api-keys 配置 DeepSeek',
                    );
                }
                try {
                    const result = await this.copywriting.generate({
                        topic: params.topic, platform: params.platform || 'douyin',
                        style: params.style, copyType: params.copyType || 'copywriting',
                        hotspotId: params.hotspotId,
                    });
                    const action: FrontendAction = {
                        type: 'notify', level: 'success',
                        message: '文本生成完成，可在 /ai-studio/history 查看',
                    };
                    return ToolRegistryService.ok(result, Date.now() - start, false, action);
                } catch (err) {
                    return ToolRegistryService.fail((err as Error).message, Date.now() - start);
                }
            },
        };
    }

    // ───── 图片生成 ─────
    private generateImage(): ToolDefinition<GenerateImageParams> {
        return {
            metadata: {
                name: 'generate_image',
                description: 'AI 生成图片，支持文生图与图生图。调用即梦 Jimeng（主）或通义万相（备）',
                category: 'generate', riskLevel: 'medium', version: '1.0.0',
                returnsDescription: '图片任务信息（taskId/状态/URL）',
                paramsSchema: {
                    type: 'object',
                    properties: {
                        prompt: { type: 'string', description: '提示词（中英文均可）' },
                        negativePrompt: { type: 'string' },
                        style: { type: 'string' },
                        aspectRatio: { type: 'string', enum: ['1:1', '9:16', '3:4', '16:9', '4:3'], default: '1:1' },
                        count: { type: 'integer', default: 1 },
                    },
                    required: ['prompt'],
                },
            },
            handler: async (params: GenerateImageParams, _ctx: ToolContext): Promise<ToolResult> => {
                const start = Date.now();
                if (!this.imageGen) {
                    return ToolRegistryService.fail(
                        'ImageGenerationService 不可用', Date.now() - start,
                        '前往 /settings/api-keys 配置即梦或通义',
                    );
                }
                try {
                    const result = await this.imageGen.generate({
                        prompt: params.prompt, negativePrompt: params.negativePrompt,
                        style: params.style, aspectRatio: params.aspectRatio || '1:1',
                        count: params.count || 1,
                    });
                    return ToolRegistryService.ok(result, Date.now() - start, false, {
                        type: 'notify', level: 'success',
                        message: '图片生成任务已提交，进度查看 /ai-studio/history',
                    });
                } catch (err) {
                    return ToolRegistryService.fail((err as Error).message, Date.now() - start);
                }
            },
        };
    }

    // ───── 视频生成 ─────
    private generateVideo(): ToolDefinition<GenerateVideoParams> {
        return {
            metadata: {
                name: 'generate_video',
                description: 'AI 生成视频，支持文生/图生/视频生。调用可灵 Kling，超长视频自动分段续写',
                category: 'generate', riskLevel: 'high', version: '1.0.0',
                requiresConfirmation: true,
                returnsDescription: '视频任务信息（taskId/状态/分段数）',
                paramsSchema: {
                    type: 'object',
                    properties: {
                        prompt: { type: 'string' },
                        duration: { type: 'integer', enum: [5, 10, 15, 30, 60, 120], default: 5 },
                        mode: { type: 'string', enum: ['standard', 'high_quality'], default: 'standard' },
                        aspectRatio: { type: 'string', default: '9:16' },
                    },
                    required: ['prompt'],
                },
            },
            handler: async (params: GenerateVideoParams, _ctx: ToolContext): Promise<ToolResult> => {
                const start = Date.now();
                if (!this.videoGen) {
                    return ToolRegistryService.fail(
                        'VideoGenerationService 不可用', Date.now() - start,
                        '前往 /settings/api-keys 配置 Kling',
                    );
                }
                try {
                    const result = await this.videoGen.generate({
                        prompt: params.prompt, duration: params.duration || 5,
                        mode: params.mode || 'standard', aspectRatio: params.aspectRatio || '9:16',
                    });
                    return ToolRegistryService.ok(result, Date.now() - start, false, {
                        type: 'notify', level: 'success',
                        message: '视频生成任务已提交，进度查看 /ai-studio/history',
                    });
                } catch (err) {
                    return ToolRegistryService.fail((err as Error).message, Date.now() - start);
                }
            },
        };
    }

    // ───── 语音合成 ─────
    private generateSpeech(): ToolDefinition<GenerateSpeechParams> {
        return {
            metadata: {
                name: 'generate_speech',
                description: '文本转语音 TTS，支持中英文多音色。Edge TTS（默认）或通义 TTS',
                category: 'generate', riskLevel: 'low', version: '1.0.0',
                returnsDescription: '音频文件 URL 与元信息',
                paramsSchema: {
                    type: 'object',
                    properties: {
                        text: { type: 'string' },
                        voice: { type: 'string', default: 'zh-CN-female' },
                        rate: { type: 'number', default: 1 },
                        pitch: { type: 'number', default: 0 },
                    },
                    required: ['text'],
                },
            },
            handler: async (params: GenerateSpeechParams, _ctx: ToolContext): Promise<ToolResult> => {
                const start = Date.now();
                if (!this.tts) {
                    return ToolRegistryService.fail('TtsService 不可用', Date.now() - start);
                }
                try {
                    const result = await this.tts.synthesize({
                        text: params.text, voice: params.voice || 'zh-CN-female',
                        rate: params.rate || 1, pitch: params.pitch || 0,
                    });
                    return ToolRegistryService.ok(result, Date.now() - start);
                } catch (err) {
                    return ToolRegistryService.fail((err as Error).message, Date.now() - start);
                }
            },
        };
    }

    // ───── 爆款分析 ─────
    private analyzeViral(): ToolDefinition<AnalyzeViralParams> {
        return {
            metadata: {
                name: 'analyze_viral',
                description: '分析爆款内容结构，提取标题/节奏/情绪/互动要素，支持生成变体',
                category: 'generate', riskLevel: 'low', version: '1.0.0',
                returnsDescription: '爆款分析报告（雷达图数据 + 结构要素）',
                paramsSchema: {
                    type: 'object',
                    properties: {
                        content: { type: 'string', description: '内容文本或链接' },
                        platform: { type: 'string', default: 'douyin' },
                    },
                    required: ['content'],
                },
            },
            handler: async (params: AnalyzeViralParams, ctx: ToolContext): Promise<ToolResult> => {
                const start = Date.now();
                if (!this.viral) {
                    return ToolRegistryService.fail(
                        'ViralAnalyzerService 不可用', Date.now() - start,
                        '前往 /ai-studio/viral-replicator',
                    );
                }
                try {
                    const result = await this.viral.analyze(ctx.userId, {
                        content: params.content, platform: params.platform || 'douyin',
                    });
                    return ToolRegistryService.ok(result, Date.now() - start, false, {
                        type: 'navigate', target: '/ai-studio/viral-replicator',
                    });
                } catch (err) {
                    return ToolRegistryService.fail((err as Error).message, Date.now() - start);
                }
            },
        };
    }

    // ───── 多平台适配 ─────
    private adaptMultiplatform(): ToolDefinition<AdaptMultiplatformParams> {
        return {
            metadata: {
                name: 'adapt_multiplatform',
                description: '将一段内容适配到多平台（抖音/小红书/视频号），自动调整风格/长度/emoji',
                category: 'generate', riskLevel: 'low', version: '1.0.0',
                returnsDescription: '多平台适配版本（douyin/xiaohongshu/wechat_channel 三个版本）',
                paramsSchema: {
                    type: 'object',
                    properties: {
                        content: { type: 'string' },
                        platforms: { type: 'array', items: { type: 'string', enum: ['douyin', 'xiaohongshu', 'wechat_channel'] } },
                    },
                    required: ['content'],
                },
            },
            handler: async (params: AdaptMultiplatformParams, _ctx: ToolContext): Promise<ToolResult> => {
                const start = Date.now();
                if (!this.llmRouter) {
                    return ToolRegistryService.fail('LLMRouterService 不可用', Date.now() - start);
                }
                try {
                    const platforms = params.platforms || ['douyin', 'xiaohongshu', 'wechat_channel'];
                    const adaptations: Record<string, string> = {};
                    for (const p of platforms) {
                        const prompt = this.buildAdaptationPrompt(params.content, p);
                        const result = await this.llmRouter.chat(prompt, { taskType: 'copywriting' });
                        const typed = result as LlmChatAdaptationResult | null;
                        adaptations[p] = typed?.content || String(result);
                    }
                    return ToolRegistryService.ok({ adaptations }, Date.now() - start);
                } catch (err) {
                    return ToolRegistryService.fail((err as Error).message, Date.now() - start);
                }
            },
        };
    }

    /** 构建多平台适配 LLM 提示词：不同平台风格差异显著，分平台提示词引导产出符合调性的内容 */
    private buildAdaptationPrompt(content: string, platform: string): string {
        const guides: Record<string, string> = {
            douyin: '口语化、前3秒钩子、制造悬念、CTA引导互动',
            xiaohongshu: 'emoji丰富、分段清爽、种草语气、生活场景化',
            wechat_channel: '专业感、知识分享、标题精炼、价值导向',
        };
        return `请将以下内容适配到【${platform}】平台。\n风格指南：${guides[platform] || ''}\n\n原文：${content}\n\n请输出适配版本（不要解释）：`;
    }
}
