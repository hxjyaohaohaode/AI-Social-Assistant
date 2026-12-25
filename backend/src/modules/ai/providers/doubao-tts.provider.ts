/**
 * 豆包语音合成 Provider（火山引擎）
 *
 * 设计意图：
 *   1. 接入火山引擎豆包语音合成大模型 2.0（seed-tts-2.0），提供高质量 TTS。
 *   2. 支持多语种/多方言，音色丰富，适用于视频配音、内容播报等场景。
 *   3. 采用 X-Api-Key 鉴权（非 HMAC 签名），简化接入流程。
 *
 * 鉴权方式（新版控制台）：
 *   - X-Api-Key: API Key（从控制台获取）
 *   - X-Api-Resource-Id: seed-tts-2.0
 *   - X-Api-Request-Id: UUID（每次请求唯一）
 *
 * 信息来源：火山引擎语音技术官方文档 2026-07
 *   https://www.volcengine.com/docs/6561/2528925
 */
import { Injectable, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { randomUUID } from 'crypto';
import { BaseProvider } from './base.provider';
import {
    AIProvider,
    ChatOptions,
    TtsOptions,
    AudioResult,
    ProviderCapability,
    ProviderMetadata,
    Modality,
} from './ai-provider.interface';
import { ApiKeysService } from '../../api-keys/api-keys.service';

@Injectable()
export class DoubaoTtsProvider extends BaseProvider implements AIProvider {
    private readonly endpoint =
        'https://openspeech.bytedance.com/api/v3/tts/unidirectional';
    private readonly resourceId = 'seed-tts-2.0';

    readonly name = '豆包TTS';
    readonly modelId = 'seed-tts-2.0';
    readonly capabilities: ProviderCapability[] = ['tts'];
    readonly modalities: Modality[] = ['audio'];

    constructor(
        configService: ConfigService,
        httpService: HttpService,
        @Inject(forwardRef(() => ApiKeysService))
        apiKeysService: ApiKeysService,
    ) {
        super({ configService, httpService, apiKeysService }, 'DoubaoTtsProvider');
    }

    /**
     * 语音合成：调用豆包 TTS 单向流式 HTTP 接口
     * 设计意图：基于 HTTP Chunked 协议流式返回音频，一次性输入文本
     */
    async synthesize(text: string, options?: TtsOptions): Promise<AudioResult> {
        if (this.circuitBreaker.isOpen()) {
            throw new Error('豆包TTS服务暂时不可用（熔断器开启）');
        }

        const apiKey = await this.loadApiKey('doubao_tts', 'DOUBAO_TTS_API_KEY');
        if (!apiKey) {
            throw new Error(
                '豆包TTS API Key未配置，请在系统设置>API密钥管理中添加火山引擎语音API Key',
            );
        }

        const voice = options?.voice || 'zh_female_vv_bigtts';
        const format = options?.format || 'mp3';
        const speechRate = this.mapRate(options?.rate);
        const loudnessRate = this.mapPitch(options?.pitch);

        try {
            const response = await firstValueFrom(
                this.httpService.post(
                    this.endpoint,
                    {
                        req_params: {
                            text,
                            speaker: voice,
                            audio_params: {
                                format,
                                sample_rate: 24000,
                                speech_rate: speechRate,
                                loudness_rate: loudnessRate,
                            },
                        },
                    },
                    {
                        headers: {
                            'X-Api-Key': apiKey,
                            'X-Api-Resource-Id': this.resourceId,
                            'X-Api-Request-Id': randomUUID(),
                            'Content-Type': 'application/json',
                        },
                        responseType: 'arraybuffer',
                        timeout: 30000,
                    },
                ),
            );

            this.circuitBreaker.recordSuccess();
            const audioBuffer = Buffer.from(response.data as ArrayBuffer);
            const base64 = audioBuffer.toString('base64');

            return {
                url: `data:audio/${format};base64,${base64}`,
                format,
            };
        } catch (error) {
            this.circuitBreaker.recordFailure();
            throw this.formatError(error, '豆包TTS合成');
        }
    }

    /** 将 TtsOptions.rate (0-2) 映射到豆包 speech_rate (-50 to 100) */
    private mapRate(rate: number | undefined): number {
        if (rate === undefined) return 0;
        // 0 → -50 (0.5x), 1 → 0 (1x), 2 → 100 (2x)
        return Math.round((rate - 1) * 100);
    }

    /** 将 TtsOptions.pitch 映射到豆包 loudness_rate (-50 to 100) */
    private mapPitch(pitch: number | undefined): number {
        if (pitch === undefined) return 0;
        return Math.round(pitch * 50);
    }

    isAvailable(): boolean {
        return !this.circuitBreaker.isOpen();
    }

    getMetadata(): ProviderMetadata {
        return {
            vendor: 'VolcEngine',
            modelId: this.modelId,
            contextWindow: 0,
            pricePer1kInput: 0.1,
            pricePer1kOutput: 0,
            rateLimit: { rpm: 50, tpm: 0 },
            modality: this.modalities,
            capabilities: this.capabilities,
            status: 'active',
            docUrl: 'https://www.volcengine.com/docs/6561/2528925',
        };
    }

    async chat(prompt: string, options?: ChatOptions): Promise<string> {
        void prompt;
        void options;
        throw new Error('豆包TTS不支持对话功能');
    }
}
