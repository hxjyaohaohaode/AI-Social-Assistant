import { Injectable, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { BaseProvider } from './base.provider';
import {
    AIProvider,
    ChatOptions,
    ImageOptions,
    ImageResult,
    ProviderCapability,
    ProviderMetadata,
    Modality,
} from './ai-provider.interface';
import { ApiKeysService } from '../../api-keys/api-keys.service';
import { AiProviderCallError } from '../../api-keys/fallback/ai-provider-fallback.types';

/**
 * 通义万相 V2 图像生成 Provider
 *
 * 接入 wanxiang-2.1 模型。
 * 通过阿里云 DashScope 异步任务接口提供图像生成。
 *
 * Task 3.3（2026-08-14）：新增 generateImageWithCredentials——作为图像能力
 * 跨供应商降级链（jimeng→tongyi）的执行器，由 AiProviderFallbackService 以
 * 指定 Key 调用；HTTP 401/403/429 映射为 AiProviderCallError 供轮换层判定。
 *
 * 信息来源：阿里云 DashScope 官方文档 2026-07
 *   https://help.aliyun.com/zh/dashscope/developer-reference/api-details-9
 */
@Injectable()
export class TongyiWanxiangV2Provider extends BaseProvider implements AIProvider {
    private readonly baseUrl: string;

    readonly name = '通义万相V2';
    readonly modelId = 'wanxiang-2.1';
    readonly capabilities: ProviderCapability[] = ['image-gen'];
    readonly modalities: Modality[] = ['image'];

    constructor(
        configService: ConfigService,
        httpService: HttpService,
        @Inject(forwardRef(() => ApiKeysService))
        apiKeysService: ApiKeysService,
    ) {
        super({ configService, httpService, apiKeysService }, 'TongyiWanxiangV2Provider');
        this.baseUrl = this.configService.get<string>(
            'TONGYI_BASE_URL',
            'https://dashscope.aliyuncs.com/api/v1',
        );
    }

    /**
     * 图像生成：调用 DashScope 异步任务接口
     * 设计意图：DashScope 图像生成为异步任务，需要轮询任务状态
     */
    async generateImage(
        prompt: string,
        options?: ImageOptions,
    ): Promise<ImageResult> {
        const apiKey = await this.loadApiKey('tongyi', 'TONGYI_API_KEY');
        return this.generateImageWithCredentials(prompt, options, apiKey);
    }

    /**
     * 以指定 Key 生成图像（Task 3.3：图像能力降级链 jimeng→tongyi 执行器）。
     * 设计意图：Key 由 AiProviderFallbackService 解密注入，本方法不再自取 Key；
     * 401/403/429 抛 AiProviderCallError 供轮换层切 Key 与冷却标记。
     */
    async generateImageWithCredentials(
        prompt: string,
        options: ImageOptions | undefined,
        apiKey: string,
    ): Promise<ImageResult> {
        if (this.circuitBreaker.isOpen()) {
            throw new Error('通义万相V2服务暂时不可用');
        }
        if (!apiKey) {
            throw new AiProviderCallError('tongyi', 'auth_failed');
        }

        try {
            const response = await firstValueFrom(
                this.httpService.post(
                    `${this.baseUrl}/services/aigc/text2image/image-synthesis`,
                    {
                        model: this.modelId,
                        input: { prompt },
                        parameters: {
                            size: '1024*1024',
                            n: options?.n || 1,
                            negative_prompt: options?.negativePrompt,
                        },
                    },
                    {
                        headers: {
                            Authorization: `Bearer ${apiKey}`,
                            'Content-Type': 'application/json',
                            'X-DashScope-Async': 'enable',
                        },
                        // P1：图片任务提交超时 30s
                        timeout: 30000,
                    },
                ),
            );

            this.circuitBreaker.recordSuccess();
            const requestId = response.data?.output?.task_id;
            if (requestId) {
                const urls = await this.pollAsyncResult(requestId, apiKey);
                return { urls };
            }
            const urls: string[] =
                response.data?.output?.results?.map((r: { url: string }) => r.url) || [];
            return { urls };
        } catch (error) {
            if (error instanceof AiProviderCallError) throw error;
            this.circuitBreaker.recordFailure();
            throw this.toCallError('tongyi', error, '通义万相V2生成');
        }
    }

    /**
     * 供应商 HTTP 错误 → 轮换判定错误（Task 3.3，语义同 JimengV4Provider）。
     */
    private toCallError(provider: string, error: unknown, action: string): Error {
        const status = (error as { response?: { status?: number } })?.response?.status;
        if (status === 401 || status === 403) {
            return new AiProviderCallError(provider, 'auth_failed', status);
        }
        if (status === 429) {
            return new AiProviderCallError(provider, 'rate_limited', status);
        }
        return this.formatError(error, action);
    }

    /**
     * 轮询异步任务结果
     * 设计意图：DashScope 图像生成需 5-30s，最多轮询 30 次（共 150s）
     */
    private async pollAsyncResult(taskId: string, apiKey: string): Promise<string[]> {
        const maxAttempts = 30;
        const interval = 5000;

        for (let i = 0; i < maxAttempts; i++) {
            await new Promise((resolve) => setTimeout(resolve, interval));

            const response = await firstValueFrom(
                this.httpService.get(`${this.baseUrl}/tasks/${taskId}`, {
                    headers: { Authorization: `Bearer ${apiKey}` },
                    // P1：轮询查询超时 15s
                    timeout: 15000,
                }),
            );

            const status = response.data?.output?.task_status;
            if (status === 'SUCCEEDED') {
                return (
                    response.data?.output?.results?.map((r: { url: string }) => r.url) || []
                );
            }
            if (status === 'FAILED') {
                throw new Error(`通义万相V2异步任务失败: ${response.data?.output?.message}`);
            }
        }
        throw new Error('通义万相V2异步任务超时');
    }

    isAvailable(): boolean {
        return !this.circuitBreaker.isOpen();
    }

    getMetadata(): ProviderMetadata {
        return {
            vendor: 'Aliyun',
            modelId: this.modelId,
            contextWindow: 0,
            pricePer1kInput: 0.016,
            pricePer1kOutput: 0,
            rateLimit: { rpm: 20, tpm: 0 },
            modality: this.modalities,
            capabilities: this.capabilities,
            status: 'active',
            docUrl: 'https://help.aliyun.com/zh/dashscope/developer-reference/api-details-9',
        };
    }

    async chat(prompt: string, options?: ChatOptions): Promise<string> {
        void prompt;
        void options;
        throw new Error('通义万相V2不支持对话功能');
    }
}
