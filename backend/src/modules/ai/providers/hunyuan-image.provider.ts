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

/**
 * 腾讯混元图像生成 Provider
 *
 * 接入 hunyuan-image 模型，提供高质量图像生成。
 *
 * 信息来源：腾讯混元大模型官方文档 2026-07
 *   https://cloud.tencent.com/document/product/1729/97731
 */
@Injectable()
export class HunyuanImageProvider extends BaseProvider implements AIProvider {
    private readonly baseUrl: string;

    readonly name = '混元图像';
    readonly modelId = 'hunyuan-image';
    readonly capabilities: ProviderCapability[] = ['image-gen'];
    readonly modalities: Modality[] = ['image'];

    constructor(
        configService: ConfigService,
        httpService: HttpService,
        @Inject(forwardRef(() => ApiKeysService))
        apiKeysService: ApiKeysService,
    ) {
        super({ configService, httpService, apiKeysService }, 'HunyuanImageProvider');
        this.baseUrl = this.configService.get<string>(
            'HUNYUAN_BASE_URL',
            'https://api.hunyuan.cloud.tencent.com/v1',
        );
    }

    /**
     * 图像生成：调用混元 OpenAI 兼容图像生成接口
     */
    async generateImage(
        prompt: string,
        options?: ImageOptions,
    ): Promise<ImageResult> {
        if (this.circuitBreaker.isOpen()) {
            throw new Error('混元图像服务暂时不可用');
        }

        const apiKey = await this.loadApiKey('hunyuan', 'HUNYUAN_API_KEY');
        if (!apiKey) {
            throw new Error('混元 API Key未配置');
        }

        try {
            const response = await firstValueFrom(
                this.httpService.post(
                    `${this.baseUrl}/images/generations`,
                    {
                        model: this.modelId,
                        prompt,
                        n: options?.n || 1,
                        negative_prompt: options?.negativePrompt,
                    },
                    {
                        headers: {
                            Authorization: `Bearer ${apiKey}`,
                            'Content-Type': 'application/json',
                        },
                        // P1：图片任务提交超时 30s
                        timeout: 30000,
                    },
                ),
            );

            this.circuitBreaker.recordSuccess();
            const urls: string[] =
                response.data?.data?.map((d: { url?: string }) => d.url || '').filter(Boolean) || [];
            return { urls };
        } catch (error) {
            this.circuitBreaker.recordFailure();
            throw this.formatError(error, '混元图像生成');
        }
    }

    isAvailable(): boolean {
        return !this.circuitBreaker.isOpen();
    }

    getMetadata(): ProviderMetadata {
        return {
            vendor: 'Tencent',
            modelId: this.modelId,
            contextWindow: 0,
            pricePer1kInput: 0.08,
            pricePer1kOutput: 0,
            rateLimit: { rpm: 10, tpm: 0 },
            modality: this.modalities,
            capabilities: this.capabilities,
            status: 'active',
            docUrl: 'https://cloud.tencent.com/document/product/1729/97731',
        };
    }

    async chat(prompt: string, options?: ChatOptions): Promise<string> {
        void prompt;
        void options;
        throw new Error('混元图像不支持对话功能');
    }
}
