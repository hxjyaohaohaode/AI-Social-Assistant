import { Injectable, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import * as crypto from 'crypto';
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
 * 可灵 V3 视频生成 Provider
 *
 * 接入 kling-3.0 模型，支持文生视频、图生视频、视频生视频。
 *
 * 信息来源：可灵 AI 官方文档 2026-07
 *   https://platform.klingai.com/docs
 */
@Injectable()
export class KlingV3Provider extends BaseProvider implements AIProvider {
    private readonly baseUrl: string;

    readonly name = '可灵V3';
    readonly modelId = 'kling-3.0';
    readonly capabilities: ProviderCapability[] = ['video-gen'];
    readonly modalities: Modality[] = ['video'];

    constructor(
        configService: ConfigService,
        httpService: HttpService,
        @Inject(forwardRef(() => ApiKeysService))
        apiKeysService: ApiKeysService,
    ) {
        super({ configService, httpService, apiKeysService }, 'KlingV3Provider');
        this.baseUrl = this.configService.get<string>(
            'KLING_BASE_URL',
            'https://api.klingai.com/v1',
        );
    }

    /**
     * 视频生成：调用可灵 V3 文生视频接口
     * 设计意图：kling-3.0 较 v2 在画面稳定性、运动连贯性方面有显著提升
     */
    async generateVideo(
        prompt: string,
        options?: VideoOptions,
    ): Promise<VideoResult> {
        if (this.circuitBreaker.isOpen()) {
            throw new Error('可灵V3服务暂时不可用');
        }

        const creds = await this.getCredentials();
        if (!creds.accessKey || !creds.secretKey) {
            throw new Error('可灵凭据未配置');
        }

        const token = this.generateJwtToken(creds.accessKey, creds.secretKey);
        const body: Record<string, unknown> = {
            model_name: 'kling-v3',
            prompt,
        };
        if (options?.duration) body.duration = options.duration;
        if (options?.referenceImage) {
            body.image_list = [{ image_url: options.referenceImage, image_type: 'first_frame' }];
        }
        if (options?.referenceVideo) {
            body.video_list = [{ video_url: options.referenceVideo, refer_type: 'feature' }];
        }

        try {
            const response = await firstValueFrom(
                this.httpService.post(`${this.baseUrl}/videos/text2video`, body, {
                    headers: {
                        Authorization: `Bearer ${token}`,
                        'Content-Type': 'application/json',
                    },
                    // P1：视频任务提交超时 30s
                    timeout: 30000,
                }),
            );

            this.circuitBreaker.recordSuccess();
            const taskId = response.data?.data?.task_id;
            if (!taskId) {
                throw new Error(`可灵V3未返回task_id: ${JSON.stringify(response.data)}`);
            }
            return {
                url: '',
                metadata: { taskId, async: true },
            };
        } catch (error) {
            this.circuitBreaker.recordFailure();
            throw this.formatError(error, '可灵V3视频生成');
        }
    }

    /**
     * 加载可灵凭据（Access Key + Secret Key）
     */
    private async getCredentials(): Promise<{ accessKey: string; secretKey: string }> {
        try {
            const keys = await this.apiKeysService.loadActiveKeysByProvider('kling');
            if (keys.length > 0) {
                const key = keys[Math.floor(Math.random() * keys.length)];
                const decrypted = await this.apiKeysService.getDecryptedKey(key.id);
                await this.apiKeysService.incrementUsage(key.id);
                return {
                    accessKey: decrypted.apiKey || '',
                    secretKey: decrypted.apiSecret || '',
                };
            }
        } catch {
            this.logger.warn('从数据库加载可灵凭据失败，回退到环境变量');
        }
        return {
            accessKey: this.configService.get<string>('KLING_ACCESS_KEY', ''),
            secretKey: this.configService.get<string>('KLING_SECRET_KEY', ''),
        };
    }

    /**
     * 生成 JWT Token：可灵 API 鉴权方式
     * 设计依据：可灵官方文档 https://platform.klingai.com/docs/authentication
     */
    private generateJwtToken(accessKey: string, secretKey: string): string {
        const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
        const now = Math.floor(Date.now() / 1000);
        const payload = Buffer.from(JSON.stringify({
            iss: accessKey,
            exp: now + 1800,
            nbf: now - 5,
        })).toString('base64url');
        const signature = crypto
            .createHmac('sha256', secretKey)
            .update(`${header}.${payload}`)
            .digest('base64url');
        return `${header}.${payload}.${signature}`;
    }

    /**
     * 查询异步任务结果
     *
     * 设计意图：可灵 V3 视频生成为异步接口，需轮询 task_id 获取最终视频 URL
     * 信息来源：可灵 AI 官方文档
     *   https://platform.klingai.com/docs/api-reference/video-generation/get-video
     *
     * @returns status: succeed 时返回 video_url；其他状态返回 status 字段
     */
    async queryTask(taskId: string): Promise<{
        status: 'submitted' | 'processing' | 'succeed' | 'failed';
        videoUrl?: string;
        coverUrl?: string;
        duration?: number;
        errorMessage?: string;
    }> {
        const creds = await this.getCredentials();
        if (!creds.accessKey || !creds.secretKey) {
            throw new Error('可灵凭据未配置，无法查询任务结果');
        }

        const token = this.generateJwtToken(creds.accessKey, creds.secretKey);

        try {
            const response = await firstValueFrom(
                this.httpService.get(
                    `${this.baseUrl}/videos/text2video/${taskId}`,
                    {
                        headers: { Authorization: `Bearer ${token}` },
                        // P1：轮询查询超时 15s
                        timeout: 15000,
                    },
                ),
            );

            const data = response.data?.data || {};
            const taskStatus = (data.task_status as string) || 'processing';

            if (taskStatus === 'succeed') {
                const videos = data.task_result?.videos || [];
                return {
                    status: 'succeed',
                    videoUrl: videos[0]?.url,
                    coverUrl: videos[0]?.cover_image_url,
                    duration: data.task_result?.duration,
                };
            }
            if (taskStatus === 'failed') {
                return {
                    status: 'failed',
                    errorMessage: (data.task_status_msg as string) || '可灵任务失败',
                };
            }
            return { status: taskStatus as 'submitted' | 'processing' };
        } catch (error) {
            throw this.formatError(error, '可灵V3任务查询');
        }
    }

    isAvailable(): boolean {
        return !this.circuitBreaker.isOpen();
    }

    getMetadata(): ProviderMetadata {
        return {
            vendor: 'Kuaishou',
            modelId: this.modelId,
            contextWindow: 0,
            pricePer1kInput: 0.5,
            pricePer1kOutput: 0,
            rateLimit: { rpm: 5, tpm: 0 },
            modality: this.modalities,
            capabilities: this.capabilities,
            status: 'active',
            docUrl: 'https://platform.klingai.com/docs',
        };
    }

    async chat(prompt: string, options?: ChatOptions): Promise<string> {
        void prompt;
        void options;
        throw new Error('可灵V3不支持对话功能');
    }
}
