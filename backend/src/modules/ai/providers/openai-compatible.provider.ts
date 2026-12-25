/**
 * OpenAI 兼容协议基类
 *
 * 设计意图：
 *   1. DeepSeek / Kimi / Qwen / GLM / MiniMax / Doubao / Hunyuan 等主流厂商均
 *      提供 OpenAI 兼容的 /chat/completions 接口，请求/响应格式高度同构
 *   2. 通过该基类集中处理 chat / streamChat 通用逻辑，子类只需提供：
 *      - 厂商信息（vendor、envKey、baseUrlEnvKey、modelId）
 *      - 元信息（contextWindow、价格、限流）
 *   3. 显著降低代码重复，符合 DRY 原则
 *
 * 信息来源：OpenAI Chat Completions API 官方规范
 *   https://platform.openai.com/docs/api-reference/chat
 */
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { BaseProvider } from './base.provider';
import {
    AIProvider,
    ChatOptions,
    ProviderCapability,
    ProviderMetadata,
    Modality,
} from './ai-provider.interface';
import { ApiKeysService } from '../../api-keys/api-keys.service';

/** OpenAI 兼容 Provider 子类配置 */
export interface OpenAICompatibleConfig {
    /** 厂商中英文名 */
    vendor: string;
    /** 数据库中的 provider 标识 */
    providerKey: string;
    /** API Key 环境变量名 */
    apiKeyEnv: string;
    /** Base URL 环境变量名 */
    baseUrlEnv: string;
    /** 默认 Base URL */
    baseUrlDefault: string;
    /** 模型 ID */
    modelId: string;
    /** 上下文窗口 */
    contextWindow: number;
    /** 价格（元/1k token） */
    pricePer1kInput?: number;
    pricePer1kOutput?: number;
    /** 限流 */
    rateLimit?: { rpm: number; tpm: number };
    /** 文档地址 */
    docUrl?: string;
    /** 状态 */
    status?: 'active' | 'deprecated' | 'beta';
    /** 是否支持流式 */
    supportsStream?: boolean;
    /** 是否支持视觉（多模态） */
    supportsVision?: boolean;
}

export abstract class OpenAICompatibleProvider extends BaseProvider implements AIProvider {
    protected readonly config: OpenAICompatibleConfig;
    protected readonly baseUrl: string;

    readonly name: string;
    readonly modelId: string;
    readonly capabilities: ProviderCapability[];
    readonly modalities: Modality[];

    constructor(
        configService: ConfigService,
        httpService: HttpService,
        apiKeysService: ApiKeysService,
        config: OpenAICompatibleConfig,
    ) {
        super({ configService, httpService, apiKeysService }, config.vendor + 'Provider');
        this.config = config;
        this.baseUrl = this.configService.get<string>(
            config.baseUrlEnv,
            config.baseUrlDefault,
        );
        this.name = config.vendor;
        this.modelId = config.modelId;

        const caps: ProviderCapability[] = ['chat'];
        if (config.supportsStream !== false) caps.push('stream');
        if (config.supportsVision) {
            caps.push('vision');
            this.modalities = ['text', 'multimodal'];
        } else {
            this.modalities = ['text'];
        }
        this.capabilities = caps;
    }

    /** 加载 API Key：优先数据库，回退环境变量 */
    protected async loadKey(): Promise<string> {
        return this.loadApiKey(this.config.providerKey, this.config.apiKeyEnv);
    }

    async chat(prompt: string, options?: ChatOptions): Promise<string> {
        if (this.circuitBreaker.isOpen()) {
            throw new Error(`${this.name} 熔断器开启`);
        }

        const apiKey = await this.loadKey();
        if (!apiKey) {
            throw new Error(
                `${this.name} API Key未配置，请在系统设置>API密钥管理中添加`,
            );
        }

        const messages = this.buildMessages(prompt, options);

        try {
            const response = await firstValueFrom(
                this.httpService.post(
                    `${this.baseUrl}/chat/completions`,
                    {
                        model: this.modelId,
                        messages,
                        temperature: options?.temperature ?? 0.7,
                        top_p: options?.topP,
                        max_tokens: options?.maxTokens ?? 2048,
                    },
                    {
                        headers: {
                            Authorization: `Bearer ${apiKey}`,
                            'Content-Type': 'application/json',
                        },
                        // P1：LLM 文本生成超时 60s（覆盖模块级默认 30s）
                        timeout: 60000,
                        // P1：路由器超时时通过 AbortController 真正中断底层请求
                        signal: options?.signal,
                    },
                ),
            );

            this.circuitBreaker.recordSuccess();
            const content = response.data?.choices?.[0]?.message?.content;
            if (!content) {
                throw new Error(`${this.name} 返回空内容`);
            }
            return content;
        } catch (error) {
            this.circuitBreaker.recordFailure();
            throw this.formatError(error, `${this.name} 调用`);
        }
    }

    /**
     * 流式对话：兼容 OpenAI SSE 协议
     * 设计意图：用于 SSE 端点，让前端实时显示生成内容
     */
    async *streamChat(
        prompt: string,
        options?: ChatOptions,
    ): AsyncGenerator<string, void, unknown> {
        if (this.circuitBreaker.isOpen()) {
            throw new Error(`${this.name} 熔断器开启`);
        }

        const apiKey = await this.loadKey();
        if (!apiKey) {
            throw new Error(`${this.name} API Key未配置`);
        }

        const messages = this.buildMessages(prompt, options);

        const response = await fetch(`${this.baseUrl}/chat/completions`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${apiKey}`,
                'Content-Type': 'application/json',
                Accept: 'text/event-stream',
            },
            body: JSON.stringify({
                model: this.modelId,
                messages,
                temperature: options?.temperature ?? 0.7,
                max_tokens: options?.maxTokens ?? 2048,
                stream: true,
            }),
        });

        if (!response.ok || !response.body) {
            const errText = await response.text().catch(() => '');
            this.circuitBreaker.recordFailure();
            throw new Error(`${this.name} 流式调用失败: ${response.status} ${errText}`);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';
        let hasSuccess = false;

        try {
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split('\n');
                buffer = lines.pop() || '';

                for (const line of lines) {
                    const trimmed = line.trim();
                    if (!trimmed || !trimmed.startsWith('data:')) continue;

                    const payload = trimmed.slice('data:'.length).trim();
                    if (payload === '[DONE]') {
                        this.circuitBreaker.recordSuccess();
                        return;
                    }

                    try {
                        const json = JSON.parse(payload) as {
                            choices?: Array<{ delta?: { content?: string } }>;
                        };
                        const delta = json.choices?.[0]?.delta?.content;
                        if (delta) {
                            hasSuccess = true;
                            yield delta;
                        }
                    } catch {
                        // 跳过单行解析失败的 chunk
                    }
                }
            }
            if (hasSuccess) this.circuitBreaker.recordSuccess();
        } finally {
            reader.releaseLock();
        }
    }

    /**
   * 视觉理解：基于 OpenAI 兼容协议的多模态 messages
   */
    async vision(
        image: string | Buffer,
        prompt: string,
        options?: ChatOptions,
    ): Promise<string> {
        if (!this.config.supportsVision) {
            throw new Error(`${this.name} 不支持视觉理解`);
        }
        const imageUrl =
            typeof image === 'string'
                ? image
                : `data:image/jpeg;base64,${image.toString('base64')}`;

        // 直接调用 chat，将图片作为多模态输入传入
        return this.chat(prompt, {
            ...options,
            images: [imageUrl],
        });
    }

    /**
     * 构建 messages 数组：含 system / history / 多模态图片
     */
    private buildMessages(
        prompt: string,
        options?: ChatOptions,
    ): Array<Record<string, unknown>> {
        const messages: Array<Record<string, unknown>> = [];

        if (options?.systemPrompt) {
            messages.push({ role: 'system', content: options.systemPrompt });
        }

        if (options?.history?.length) {
            for (const h of options.history) {
                messages.push({ role: h.role, content: h.content });
            }
        }

        // 多模态：图片 + 文本
        if (options?.images?.length) {
            const content: Array<Record<string, unknown>> = options.images.map((url) => ({
                type: 'image_url',
                image_url: { url },
            }));
            content.push({ type: 'text', text: prompt });
            messages.push({ role: 'user', content });
        } else {
            messages.push({ role: 'user', content: prompt });
        }

        return messages;
    }

    isAvailable(): boolean {
        return !this.circuitBreaker.isOpen();
    }

    getMetadata(): ProviderMetadata {
        return {
            vendor: this.config.vendor,
            modelId: this.modelId,
            contextWindow: this.config.contextWindow,
            pricePer1kInput: this.config.pricePer1kInput,
            pricePer1kOutput: this.config.pricePer1kOutput,
            rateLimit: this.config.rateLimit,
            modality: this.modalities,
            capabilities: this.capabilities,
            status: this.config.status ?? 'active',
            docUrl: this.config.docUrl,
        };
    }
}
