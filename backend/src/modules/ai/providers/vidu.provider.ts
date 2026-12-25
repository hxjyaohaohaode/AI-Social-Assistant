import { Injectable, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { BaseProvider } from './base.provider';
import {
    AIProvider,
    ChatOptions,
    VideoOptions,
    VideoResult,
    ProviderCapability,
    ProviderMetadata,
    Modality,
} from './ai-provider.interface';
import { ApiKeysService } from '../../api-keys/api-keys.service';

/**
 * Vidu 视频生成 Provider
 *
 * 接入 vidu-q3 模型，支持文生视频、图生视频。
 *
 * 信息来源：Vidu 官方文档 2026-07
 *   https://doc.vidu.cn/
 */
@Injectable()
export class ViduProvider extends BaseProvider implements AIProvider {
    private readonly baseUrl: string;

    readonly name = 'Vidu';
    readonly modelId = 'vidu-q3';
    readonly capabilities: ProviderCapability[] = ['video-gen'];
    readonly modalities: Modality[] = ['video'];

    constructor(
        configService: ConfigService,
        httpService: HttpService,
        @Inject(forwardRef(() => ApiKeysService))
        apiKeysService: ApiKeysService,
    ) {
        super({ configService, httpService, apiKeysService }, 'ViduProvider');
        this.baseUrl = this.configService.get<string>(
            'VIDU_BASE_URL',
            'https://api.vidu.cn/v1',
        );
    }

    /**
     * 视频生成：调用 Vidu 文生视频接口
     * 设计意图：Vidu-Q3 在物理仿真、镜头运动方面表现优异
     */
    async generateVideo(
        prompt: string,
        options?: VideoOptions,
    ): Promise<VideoResult> {
        if (this.circuitBreaker.isOpen()) {
            throw new Error('Vidu服务暂时不可用');
        }

        const apiKey = await this.loadApiKey('vidu', 'VIDU_API_KEY');
        if (!apiKey) {
            throw new Error('Vidu API Key未配置');
        }

        const body: Record<string, unknown> = {
            model: this.modelId,
            prompt,
        };
        if (options?.duration) body.duration = options.duration;
        if (options?.resolution) body.resolution = options.resolution;
        if (options?.referenceImage) body.image_url = options.referenceImage;

        try {
            const response = await firstValueFrom(
                this.httpService.post(`${this.baseUrl}/video/generations`, body, {
                    headers: {
                        Authorization: `Token ${apiKey}`,
                        'Content-Type': 'application/json',
                    },
                    // P1：视频任务提交超时 30s
                    timeout: 30000,
                }),
            );

            this.circuitBreaker.recordSuccess();
            const taskId = response.data?.id || response.data?.task_id;
            if (!taskId) {
                throw new Error(`Vidu未返回任务ID: ${JSON.stringify(response.data)}`);
            }
            return {
                url: '',
                metadata: { taskId, async: true },
            };
        } catch (error) {
            this.circuitBreaker.recordFailure();
            throw this.formatError(error, 'Vidu视频生成');
        }
    }

    isAvailable(): boolean {
        return !this.circuitBreaker.isOpen();
    }

    getMetadata(): ProviderMetadata {
        return {
            vendor: 'Shengshu',
            modelId: this.modelId,
            contextWindow: 0,
            pricePer1kInput: 0.4,
            pricePer1kOutput: 0,
            rateLimit: { rpm: 5, tpm: 0 },
            modality: this.modalities,
            capabilities: this.capabilities,
            status: 'active',
            docUrl: 'https://doc.vidu.cn/',
        };
    }

    async chat(prompt: string, options?: ChatOptions): Promise<string> {
        void prompt;
        void options;
        throw new Error('Vidu不支持对话功能');
    }
}
