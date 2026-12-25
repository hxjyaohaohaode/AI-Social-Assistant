/**
 * 阿里 Paraformer 语音识别 Provider
 *
 * 设计意图：
 *   1. 接入达摩院 Paraformer-v2 中文语音识别模型，支持文件转写。
 *   2. 采用 DashScope 异步任务模式：上传音频 → 提交转写 → 轮询结果。
 *   3. 适用于视频字幕生成、会议录音转写等场景。
 *
 * 调用流程：
 *   1. 上传音频文件到 DashScope，获取 file URL
 *   2. 提交转写任务（POST /api/v1/services/audio/asr/transcription）
 *   3. 轮询任务状态（GET /api/v1/tasks/{task_id}）
 *   4. 返回转写文本
 *
 * 信息来源：阿里云 DashScope 官方文档 2026-07
 *   https://help.aliyun.com/document_detail/2797235.html
 */
import { Injectable, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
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

/** DashScope 文件上传响应 */
interface DashScopeUploadResponse {
    output?: {
        uploaded_file?: {
            url?: string;
        };
    };
}

/** DashScope 转写任务提交响应 */
interface DashScopeTaskResponse {
    output?: {
        task_id?: string;
    };
    status?: string;
}

/** DashScope 任务查询响应 */
interface DashScopeTaskResult {
    output?: {
        results?: Array<{
            transcription_url?: string;
            subtask_status?: string;
        }>;
    };
    status?: string;
}

@Injectable()
export class ParaformerProvider extends BaseProvider implements AIProvider {
    private readonly baseUrl = 'https://dashscope.aliyuncs.com/api/v1';
    private readonly maxPollAttempts = 60;
    private readonly pollIntervalMs = 2000;

    readonly name = 'Paraformer';
    readonly modelId = 'paraformer-v2';
    readonly capabilities: ProviderCapability[] = ['asr'];
    readonly modalities: Modality[] = ['audio'];

    constructor(
        configService: ConfigService,
        httpService: HttpService,
        @Inject(forwardRef(() => ApiKeysService))
        apiKeysService: ApiKeysService,
    ) {
        super({ configService, httpService, apiKeysService }, 'ParaformerProvider');
    }

    /**
     * 语音识别：上传音频 → 提交任务 → 轮询结果
     * 设计意图：DashScope 采用异步任务模式，需多步调用
     */
    async transcribe(audio: Buffer, options?: AsrOptions): Promise<string> {
        if (this.circuitBreaker.isOpen()) {
            throw new Error('Paraformer服务暂时不可用（熔断器开启）');
        }

        const apiKey = await this.loadApiKey('paraformer', 'PARAFORMER_API_KEY');
        if (!apiKey) {
            throw new Error(
                'Paraformer API Key未配置，请在系统设置>API密钥管理中添加阿里云DashScope API Key',
            );
        }

        try {
            // 步骤1：上传音频文件
            const fileUrl = await this.uploadAudio(audio, apiKey);
            this.logger.log(`音频上传成功: ${fileUrl}`);

            // 步骤2：提交转写任务
            const taskId = await this.submitTranscription(fileUrl, apiKey, options);
            this.logger.log(`转写任务已提交: ${taskId}`);

            // 步骤3：轮询任务结果
            const text = await this.pollResult(taskId, apiKey);
            this.circuitBreaker.recordSuccess();
            return text;
        } catch (error) {
            this.circuitBreaker.recordFailure();
            throw this.formatError(error, 'Paraformer语音识别');
        }
    }

    /** 上传音频文件到 DashScope，返回可访问 URL */
    private async uploadAudio(audio: Buffer, apiKey: string): Promise<string> {
        const formData = new FormData();
        const blob = new Blob([new Uint8Array(audio)]);
        formData.append('model', this.modelId);
        formData.append('purpose', 'file-extract');
        formData.append('file', blob, 'audio.mp3');

        const response = await fetch(`${this.baseUrl}/uploads`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${apiKey}` },
            body: formData,
        });

        if (!response.ok) {
            const errText = await response.text().catch(() => '');
            throw new Error(`音频上传失败: ${response.status} ${errText}`);
        }

        const data = (await response.json()) as DashScopeUploadResponse;
        const url = data.output?.uploaded_file?.url;
        if (!url) {
            throw new Error('音频上传响应缺少 file URL');
        }
        return url;
    }

    /** 提交转写任务 */
    private async submitTranscription(
        fileUrl: string,
        apiKey: string,
        options?: AsrOptions,
    ): Promise<string> {
        const body: Record<string, unknown> = {
            model: this.modelId,
            input: { file_urls: [fileUrl] },
            parameters: {
                language_hints: options?.language ? [options.language] : ['zh', 'en'],
            },
        };

        const response = await firstValueFrom(
            this.httpService.post<DashScopeTaskResponse>(
                `${this.baseUrl}/services/audio/asr/transcription`,
                body,
                {
                    headers: {
                        Authorization: `Bearer ${apiKey}`,
                        'Content-Type': 'application/json',
                    },
                    timeout: 30000,
                },
            ),
        );

        const taskId = response.data?.output?.task_id;
        if (!taskId) {
            throw new Error('提交转写任务失败：未返回 task_id');
        }
        return taskId;
    }

    /** 轮询任务结果，返回转写文本 */
    private async pollResult(taskId: string, apiKey: string): Promise<string> {
        for (let attempt = 0; attempt < this.maxPollAttempts; attempt++) {
            await this.sleep(this.pollIntervalMs);

            const response = await firstValueFrom(
                this.httpService.get<DashScopeTaskResult>(
                    `${this.baseUrl}/tasks/${taskId}`,
                    {
                        headers: { Authorization: `Bearer ${apiKey}` },
                        timeout: 10000,
                    },
                ),
            );

            const status = response.data?.status;
            if (status === 'SUCCEEDED') {
                return this.extractText(response.data);
            }
            if (status === 'FAILED') {
                throw new Error('转写任务执行失败');
            }
            // PENDING / RUNNING 继续轮询
        }
        throw new Error(`转写任务超时（${this.maxPollAttempts}次轮询）`);
    }

    /** 从任务结果中提取转写文本 */
    private async extractText(result: DashScopeTaskResult): Promise<string> {
        const transcriptionUrl = result.output?.results?.[0]?.transcription_url;
        if (!transcriptionUrl) {
            throw new Error('转写结果缺少 transcription_url');
        }

        const textResponse = await fetch(transcriptionUrl);
        if (!textResponse.ok) {
            throw new Error(`获取转写文本失败: ${textResponse.status}`);
        }

        const textData = (await textResponse.json()) as {
            transcripts?: Array<{ text?: string }>;
        };
        return textData.transcripts?.[0]?.text || '';
    }

    private sleep(ms: number): Promise<void> {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    isAvailable(): boolean {
        return !this.circuitBreaker.isOpen();
    }

    getMetadata(): ProviderMetadata {
        return {
            vendor: 'Alibaba',
            modelId: this.modelId,
            contextWindow: 0,
            pricePer1kInput: 0.06,
            pricePer1kOutput: 0,
            rateLimit: { rpm: 50, tpm: 0 },
            modality: this.modalities,
            capabilities: this.capabilities,
            status: 'active',
            docUrl: 'https://help.aliyun.com/document_detail/2797235.html',
        };
    }

    async chat(prompt: string, options?: ChatOptions): Promise<string> {
        void prompt;
        void options;
        throw new Error('Paraformer不支持对话功能');
    }
}
