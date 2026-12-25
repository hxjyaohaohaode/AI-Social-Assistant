/**
 * 模型测试场服务
 *
 * 设计意图：
 *   提供模型测试能力，允许用户直接输入测试 prompt 验证模型可用性。
 *   测试调用不占用配额，通过直接 HTTP 请求到 Provider API 完成。
 *
 *   支持两种测试模式：
 *   1. 按配置测试：使用 ModelProviderEntity 中存储的 Provider 配置
 *   2. 连接测试：验证 Provider API Key 是否有效
 *
 *   API Key 来源优先级：
 *   1. apiKeyId → 通过 ApiKeysService 解密获取
 *   2. customApiKey → 通过 ApiKeyCryptoService 解密获取
 *
 * 信息时效：截至 2026-07-15
 */
import { Injectable, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { AxiosError } from 'axios';
import { ModelProviderEntity } from '../entities/model-provider.entity';
import { ApiKeysService } from '../../api-keys/api-keys.service';
import { ApiKeyCryptoService } from './api-key-crypto.service';
import { ModelTestDto, TestConnectionByConfigDto } from '../dto/model-config.dto';

/** 模型测试结果 */
export interface TestResult {
    success: boolean;
    content: string;
    model: string;
    provider: string;
    duration: number;
    promptTokens: number;
    completionTokens: number;
    errorMessage?: string;
}

/** 连接测试结果 */
export interface ConnectionTestResult {
    success: boolean;
    message: string;
    latency?: number;
}

/** OpenAI 兼容响应结构 */
interface OpenAIChatResponse {
    choices: Array<{ message: { content: string } }>;
    usage?: { prompt_tokens: number; completion_tokens: number };
    error?: { message: string };
}

@Injectable()
export class ModelTestService {
    private readonly logger = new Logger(ModelTestService.name);
    private readonly defaultTimeout = 30000;

    constructor(
        @InjectRepository(ModelProviderEntity)
        private readonly providerRepo: Repository<ModelProviderEntity>,
        private readonly httpService: HttpService,
        private readonly apiKeysService: ApiKeysService,
        private readonly apiKeyCrypto: ApiKeyCryptoService,
    ) { }

    /**
     * 测试模型：直接输入 prompt，不占用配额
     * 设计意图：供模型配置中心的"测试场"功能使用
     */
    async testModel(dto: ModelTestDto): Promise<TestResult> {
        try {
            const provider = await this.findProvider(dto.providerKey);
            const apiKey = await this.resolveApiKey(provider);
            const startTime = Date.now();

            const response = await this.callChatCompletion(
                provider,
                apiKey,
                dto.prompt,
                {
                    temperature: dto.temperature ?? 0.7,
                    maxTokens: dto.maxTokens ?? 256,
                    topP: dto.topP,
                    systemPrompt: dto.systemPrompt,
                },
            );

            const duration = Date.now() - startTime;
            return {
                success: true,
                content: response.choices[0]?.message?.content || '',
                model: provider.modelId,
                provider: provider.providerKey,
                duration,
                promptTokens: response.usage?.prompt_tokens || 0,
                completionTokens: response.usage?.completion_tokens || 0,
            };
        } catch (error) {
            this.logger.error(`模型测试失败: ${(error as Error).message}`);
            return {
                success: false,
                content: '',
                model: '',
                provider: dto.providerKey,
                duration: 0,
                promptTokens: 0,
                completionTokens: 0,
                errorMessage: (error as Error).message,
            };
        }
    }

    /**
     * 测试连接：验证 Provider API Key 是否有效
     * 设计意图：快速验证 API Key 可用性，不发送实际 prompt
     */
    async testConnection(providerId: string): Promise<ConnectionTestResult> {
        try {
            const provider = await this.providerRepo.findOne({ where: { id: providerId } });
            if (!provider) {
                throw new NotFoundException(`Provider ${providerId} 不存在`);
            }

            const apiKey = await this.resolveApiKey(provider);
            const baseUrl = this.resolveBaseUrl(provider);
            const startTime = Date.now();

            // 发送 /models 请求验证连接（OpenAI 兼容协议通用）
            await firstValueFrom(
                this.httpService.get(`${baseUrl}/models`, {
                    headers: { Authorization: `Bearer ${apiKey}` },
                    timeout: 10000,
                }),
            );

            return {
                success: true,
                message: '连接测试成功',
                latency: Date.now() - startTime,
            };
        } catch (error) {
            this.logger.warn(`连接测试失败: ${(error as Error).message}`);
            return {
                success: false,
                message: `连接测试失败: ${(error as Error).message}`,
            };
        }
    }

    /**
     * 测试未入库 Provider 配置的连接
     *
     * 设计意图：
     *   供"新增 Provider"流程使用。用户在表单中填写 baseUrl + apiKey + modelName，
     *   调用本方法发送一条简短测试消息（"ping"）验证配置可用性。
     *   测试通过后前端才允许提交入库，避免无效配置污染数据库。
     *
     *   按 spec 要求"发送一条测试消息验证可用性"，
     *   而非仅请求 /models，因为部分 OpenAI 兼容服务不支持 /models 端点。
     *
     * 信息时效：截至 2026-07-15
     */
    async testConnectionByConfig(dto: TestConnectionByConfigDto): Promise<ConnectionTestResult> {
        try {
            const baseUrl = dto.baseUrl.replace(/\/$/, '');
            const startTime = Date.now();

            const body: Record<string, unknown> = {
                model: dto.modelName,
                messages: [{ role: 'user', content: 'ping' }],
                max_tokens: 5,
                temperature: 0,
            };

            await firstValueFrom(
                this.httpService.post<OpenAIChatResponse>(`${baseUrl}/chat/completions`, body, {
                    headers: {
                        Authorization: `Bearer ${dto.apiKey}`,
                        'Content-Type': 'application/json',
                    },
                    timeout: 15000,
                }),
            );

            return {
                success: true,
                message: '连接测试成功：API Key 与模型配置可用',
                latency: Date.now() - startTime,
            };
        } catch (error) {
            const errMsg = this.extractErrorMessage(error);
            this.logger.warn(`未入库 Provider 连接测试失败: ${errMsg}`);
            return {
                success: false,
                message: `连接测试失败: ${errMsg}`,
            };
        }
    }

    /** 从 HTTP 异常中提取可读错误消息 */
    private extractErrorMessage(error: unknown): string {
        if (error instanceof AxiosError) {
            const data = error.response?.data as { error?: { message?: string }; message?: string } | undefined;
            if (data?.error?.message) return data.error.message;
            if (data?.message) return data.message;
            if (error.code === 'ECONNABORTED') return '请求超时，请检查 baseUrl 是否可达';
            if (error.response) {
                return `HTTP ${error.response.status}: ${error.response.statusText}`;
            }
            return error.message;
        }
        return (error as Error).message;
    }

    /** 查找 Provider 配置 */
    private async findProvider(providerKey: string): Promise<ModelProviderEntity> {
        const provider = await this.providerRepo.findOne({ where: { providerKey } });
        if (!provider) {
            throw new NotFoundException(`Provider key ${providerKey} 不存在`);
        }
        if (!provider.isActive) {
            throw new BadRequestException(`Provider ${providerKey} 已禁用`);
        }
        return provider;
    }

    /** 解析 API Key：优先从 ApiKeysService，其次从 customApiKey */
    private async resolveApiKey(provider: ModelProviderEntity): Promise<string> {
        // 优先使用系统统一密钥管理
        if (provider.apiKeyId) {
            try {
                const { apiKey } = await this.apiKeysService.getDecryptedKey(provider.apiKeyId);
                return apiKey;
            } catch (error) {
                this.logger.warn(`通过 apiKeyId 获取密钥失败，尝试 customApiKey: ${(error as Error).message}`);
            }
        }

        // 回退到自定义密钥
        if (provider.customApiKey) {
            return this.apiKeyCrypto.decryptApiKey(provider.customApiKey);
        }

        throw new BadRequestException(`Provider ${provider.providerKey} 未配置 API Key`);
    }

    /** 解析 Base URL */
    private resolveBaseUrl(provider: ModelProviderEntity): string {
        if (provider.baseUrl) return provider.baseUrl.replace(/\/$/, '');
        throw new BadRequestException(`Provider ${provider.providerKey} 未配置 baseUrl`);
    }

    /** 调用 OpenAI 兼容的 Chat Completions API */
    private async callChatCompletion(
        provider: ModelProviderEntity,
        apiKey: string,
        prompt: string,
        params: {
            temperature: number;
            maxTokens: number;
            topP?: number;
            systemPrompt?: string;
        },
    ): Promise<OpenAIChatResponse> {
        const baseUrl = this.resolveBaseUrl(provider);
        const messages: Array<{ role: string; content: string }> = [];

        if (params.systemPrompt) {
            messages.push({ role: 'system', content: params.systemPrompt });
        }
        messages.push({ role: 'user', content: prompt });

        const body: Record<string, unknown> = {
            model: provider.modelId,
            messages,
            temperature: params.temperature,
            max_tokens: params.maxTokens,
        };
        if (params.topP !== undefined) {
            body.top_p = params.topP;
        }

        const response = await firstValueFrom(
            this.httpService.post<OpenAIChatResponse>(`${baseUrl}/chat/completions`, body, {
                headers: {
                    Authorization: `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                },
                timeout: this.defaultTimeout,
            }),
        );

        if (response.data.error) {
            throw new Error(response.data.error.message);
        }

        return response.data;
    }
}
