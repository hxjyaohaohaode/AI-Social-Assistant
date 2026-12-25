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
 * 即梦 OmniHuman 数字人 Provider
 *
 * 接入 omnihuman-1.5 模型，根据图片 + 文本生成数字人视频。
 *
 * 信息来源：火山引擎视觉智能官方文档 2026-07
 *   https://www.volcengine.com/docs/6791/1399702
 */
@Injectable()
export class OmniHumanProvider extends BaseProvider implements AIProvider {
    private readonly baseUrl = 'https://visual.volcengineapi.com';

    readonly name = 'OmniHuman';
    readonly modelId = 'omnihuman-1.5';
    readonly capabilities: ProviderCapability[] = ['video-gen'];
    readonly modalities: Modality[] = ['video'];

    constructor(
        configService: ConfigService,
        httpService: HttpService,
        @Inject(forwardRef(() => ApiKeysService))
        apiKeysService: ApiKeysService,
    ) {
        super({ configService, httpService, apiKeysService }, 'OmniHumanProvider');
    }

    /**
     * 视频生成：调用 OmniHuman 数字人生成接口
     * 设计意图：输入参考图 + 文本，生成口型同步的数字人视频
     */
    async generateVideo(
        prompt: string,
        options?: VideoOptions,
    ): Promise<VideoResult> {
        if (this.circuitBreaker.isOpen()) {
            throw new Error('OmniHuman服务暂时不可用');
        }

        const apiKey = await this.loadApiKey('jimeng', 'JIMENG_ACCESS_KEY');
        if (!apiKey) {
            throw new Error('OmniHuman凭据未配置（复用即梦凭据）');
        }

        try {
            const response = await firstValueFrom(
                this.httpService.post(
                    `${this.baseUrl}/?Action=CVProcess&Version=2022-08-31`,
                    {
                        req_key: 'omnihuman_v1.5',
                        prompt,
                        image: options?.referenceImage,
                        duration: options?.duration || 10,
                    },
                    {
                        headers: {
                            Authorization: `Bearer ${apiKey}`,
                            'Content-Type': 'application/json',
                        },
                        // P1：视频任务提交超时 30s
                        timeout: 30000,
                    },
                ),
            );

            this.circuitBreaker.recordSuccess();
            const videoUrl = response.data?.data?.video_url;
            const taskId = response.data?.data?.task_id;
            if (!videoUrl && taskId) {
                // 异步任务
                return {
                    url: '',
                    metadata: { taskId, async: true },
                };
            }
            if (!videoUrl) {
                throw new Error('OmniHuman未返回视频URL');
            }
            return {
                url: videoUrl,
                duration: options?.duration,
            };
        } catch (error) {
            this.circuitBreaker.recordFailure();
            throw this.formatError(error, 'OmniHuman生成');
        }
    }

    isAvailable(): boolean {
        return !this.circuitBreaker.isOpen();
    }

    getMetadata(): ProviderMetadata {
        return {
            vendor: 'VolcEngine',
            modelId: this.modelId,
            contextWindow: 0,
            pricePer1kInput: 0.5,
            pricePer1kOutput: 0,
            rateLimit: { rpm: 5, tpm: 0 },
            modality: this.modalities,
            capabilities: this.capabilities,
            status: 'beta',
            docUrl: 'https://www.volcengine.com/docs/6791/1399702',
        };
    }

    async chat(prompt: string, options?: ChatOptions): Promise<string> {
        void prompt;
        void options;
        throw new Error('OmniHuman不支持对话功能');
    }
}
