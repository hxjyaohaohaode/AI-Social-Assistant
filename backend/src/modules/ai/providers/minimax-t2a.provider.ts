/**
 * MiniMax T2A Provider（语音合成）
 *
 * 设计意图：
 *   1. 接入 MiniMax speech-2.8-hd 模型，提供高质量语音合成。
 *   2. 支持 40+ 语种、100+ 系统音色、复刻音色，音质表现突出。
 *   3. 采用 Bearer Token 鉴权，HTTP POST 同步返回 hex 编码音频。
 *
 * 信息来源：MiniMax 官方 API 文档 2026-07
 *   https://platform.minimax.io/docs/api-reference/speech-t2a-http
 *
 * 响应格式：
 *   - data.audio: hex 编码的音频数据
 *   - extra_info.audio_length: 音频时长（ms）
 *   - extra_info.audio_sample_rate: 采样率
 */
import { Injectable, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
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

/** MiniMax T2A API 响应结构 */
interface MiniMaxT2AResponse {
    data?: {
        audio?: string;
        status?: number;
    };
    extra_info?: {
        audio_length?: number;
        audio_sample_rate?: number;
        audio_size?: number;
    };
    base_resp?: {
        status_code?: number;
        status_msg?: string;
    };
}

@Injectable()
export class MiniMaxT2AProvider extends BaseProvider implements AIProvider {
    private readonly endpoint = 'https://api.minimax.io/v1/t2a_v2';

    readonly name = 'MiniMax T2A';
    readonly modelId = 'speech-2.8-hd';
    readonly capabilities: ProviderCapability[] = ['tts'];
    readonly modalities: Modality[] = ['audio'];

    constructor(
        configService: ConfigService,
        httpService: HttpService,
        @Inject(forwardRef(() => ApiKeysService))
        apiKeysService: ApiKeysService,
    ) {
        super({ configService, httpService, apiKeysService }, 'MiniMaxT2AProvider');
    }

    /**
     * 语音合成：调用 MiniMax T2A V2 接口
     * 设计意图：同步模式（stream=false），一次性返回完整音频
     */
    async synthesize(text: string, options?: TtsOptions): Promise<AudioResult> {
        if (this.circuitBreaker.isOpen()) {
            throw new Error('MiniMax T2A服务暂时不可用（熔断器开启）');
        }

        const apiKey = await this.loadApiKey('minimax', 'MINIMAX_API_KEY');
        if (!apiKey) {
            throw new Error(
                'MiniMax API Key未配置，请在系统设置>API密钥管理中添加',
            );
        }

        const voice = options?.voice || 'male-qn-qingse';
        const format = options?.format || 'mp3';

        try {
            const response = await firstValueFrom(
                this.httpService.post(
                    this.endpoint,
                    {
                        model: this.modelId,
                        text,
                        stream: false,
                        voice_setting: {
                            voice_id: voice,
                            speed: options?.rate ?? 1.0,
                            vol: 1.0,
                            pitch: options?.pitch ?? 0,
                        },
                        audio_setting: {
                            sample_rate: 32000,
                            bitrate: 128000,
                            format,
                            channel: 1,
                        },
                    },
                    {
                        headers: {
                            Authorization: `Bearer ${apiKey}`,
                            'Content-Type': 'application/json',
                        },
                        timeout: 30000,
                    },
                ),
            );

            const data = response.data as MiniMaxT2AResponse;

            // 检查业务错误
            if (data.base_resp?.status_code && data.base_resp.status_code !== 0) {
                throw new Error(
                    `MiniMax T2A业务错误: ${data.base_resp.status_msg || '未知错误'}`,
                );
            }

            const hexAudio = data.data?.audio;
            if (!hexAudio) {
                throw new Error('MiniMax T2A返回空音频');
            }

            this.circuitBreaker.recordSuccess();
            const audioBuffer = Buffer.from(hexAudio, 'hex');
            const base64 = audioBuffer.toString('base64');

            return {
                url: `data:audio/${format};base64,${base64}`,
                format,
                duration: data.extra_info?.audio_length,
            };
        } catch (error) {
            this.circuitBreaker.recordFailure();
            throw this.formatError(error, 'MiniMax T2A合成');
        }
    }

    isAvailable(): boolean {
        return !this.circuitBreaker.isOpen();
    }

    getMetadata(): ProviderMetadata {
        return {
            vendor: 'MiniMax',
            modelId: this.modelId,
            contextWindow: 0,
            pricePer1kInput: 0.1,
            pricePer1kOutput: 0,
            rateLimit: { rpm: 30, tpm: 0 },
            modality: this.modalities,
            capabilities: this.capabilities,
            status: 'active',
            docUrl: 'https://platform.minimax.io/docs/api-reference/speech-t2a-http',
        };
    }

    async chat(prompt: string, options?: ChatOptions): Promise<string> {
        void prompt;
        void options;
        throw new Error('MiniMax T2A不支持对话功能');
    }
}
