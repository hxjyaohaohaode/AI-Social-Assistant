/**
 * OpenAI Whisper 语音识别 Provider
 *
 * 设计意图：
 *   1. 接入 OpenAI Whisper-1 模型，支持多语言语音转文字。
 *   2. 采用 multipart/form-data 上传音频文件，同步返回转写结果。
 *   3. 支持输出格式：text / json / srt / verbose_json。
 *
 * 信息来源：OpenAI API 官方文档 2026-07
 *   https://platform.openai.com/docs/api-reference/audio
 */
import { Injectable, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { BaseProvider } from './base.provider';
import {
    AIProvider,
    ChatOptions,
    AsrOptions,
    ProviderCapability,
    ProviderMetadata,
    Modality,
} from './ai-provider.interface';
import { ApiKeysService } from '../../api-keys/api-keys.service';

/** Whisper API 响应（text 格式） */
type WhisperTextResponse = string;

/** Whisper API 响应（JSON 格式） */
interface WhisperJsonResponse {
    text?: string;
}

@Injectable()
export class WhisperProvider extends BaseProvider implements AIProvider {
    private readonly endpoint = 'https://api.openai.com/v1/audio/transcriptions';

    readonly name = 'Whisper';
    readonly modelId = 'whisper-1';
    readonly capabilities: ProviderCapability[] = ['asr'];
    readonly modalities: Modality[] = ['audio'];

    constructor(
        configService: ConfigService,
        httpService: HttpService,
        @Inject(forwardRef(() => ApiKeysService))
        apiKeysService: ApiKeysService,
    ) {
        super({ configService, httpService, apiKeysService }, 'WhisperProvider');
    }

    /**
     * 语音识别：通过 multipart/form-data 上传音频
     * 设计意图：使用原生 fetch + FormData 处理文件上传，
     *           避免 @nestjs/axios 对 multipart 的复杂配置
     */
    async transcribe(audio: Buffer, options?: AsrOptions): Promise<string> {
        if (this.circuitBreaker.isOpen()) {
            throw new Error('Whisper服务暂时不可用（熔断器开启）');
        }

        const apiKey = await this.loadApiKey('whisper', 'OPENAI_API_KEY');
        if (!apiKey) {
            throw new Error(
                'OpenAI API Key未配置，请在系统设置>API密钥管理中添加',
            );
        }

        const responseFormat = options?.format || 'text';

        try {
            const formData = new FormData();
            const blob = new Blob([new Uint8Array(audio)], { type: 'audio/mpeg' });
            formData.append('file', blob, 'audio.mp3');
            formData.append('model', this.modelId);
            formData.append('response_format', responseFormat);
            if (options?.language) {
                formData.append('language', options.language);
            }

            const response = await fetch(this.endpoint, {
                method: 'POST',
                headers: { Authorization: `Bearer ${apiKey}` },
                body: formData,
                // P1：ASR 音频上传超时 60s（原实现无超时，慢上传会无限挂起）
                signal: AbortSignal.timeout(60000),
            });

            if (!response.ok) {
                const errText = await response.text().catch(() => '');
                throw new Error(`Whisper API调用失败: ${response.status} ${errText}`);
            }

            this.circuitBreaker.recordSuccess();

            // text 格式直接返回字符串，json 格式需解析
            if (responseFormat === 'text' || responseFormat === 'srt') {
                return (await response.text()) as WhisperTextResponse;
            }
            const json = (await response.json()) as WhisperJsonResponse;
            return json.text || '';
        } catch (error) {
            this.circuitBreaker.recordFailure();
            throw this.formatError(error, 'Whisper语音识别');
        }
    }

    isAvailable(): boolean {
        return !this.circuitBreaker.isOpen();
    }

    getMetadata(): ProviderMetadata {
        return {
            vendor: 'OpenAI',
            modelId: this.modelId,
            contextWindow: 0,
            pricePer1kInput: 0.1,
            pricePer1kOutput: 0,
            rateLimit: { rpm: 50, tpm: 0 },
            modality: this.modalities,
            capabilities: this.capabilities,
            status: 'active',
            docUrl: 'https://platform.openai.com/docs/api-reference/audio',
        };
    }

    async chat(prompt: string, options?: ChatOptions): Promise<string> {
        void prompt;
        void options;
        throw new Error('Whisper不支持对话功能');
    }
}
