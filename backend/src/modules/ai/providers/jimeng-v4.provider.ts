import { Injectable, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import * as crypto from 'crypto';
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
 * 即梦 V4 图像生成 Provider
 *
 * 接入 jimeng-4.0 模型，通过火山引擎视觉智能 OpenAPI 提供图像生成。
 * 替代旧版 jimeng-3.0-pro。
 *
 * Task 3.3（2026-08-14）：新增 generateImageWithCredentials——由兜底矩阵
 * (AiProviderFallbackService) 以指定 Key 调用，支持多 Key 轮换；
 * HTTP 401/403/429 映射为 AiProviderCallError（auth_failed/rate_limited），
 * 供轮换层判定切 Key 与冷却标记。
 *
 * 信息来源：火山引擎视觉智能官方文档 2026-07
 *   https://www.volcengine.com/docs/6791/1399046
 */
@Injectable()
export class JimengV4Provider extends BaseProvider implements AIProvider {
    private readonly baseUrl = 'https://visual.volcengineapi.com';
    private readonly accessKeyId: string;
    private readonly secretAccessKey: string;

    readonly name = '即梦V4';
    readonly modelId = 'jimeng-4.0';
    readonly capabilities: ProviderCapability[] = ['image-gen'];
    readonly modalities: Modality[] = ['image'];

    constructor(
        configService: ConfigService,
        httpService: HttpService,
        @Inject(forwardRef(() => ApiKeysService))
        apiKeysService: ApiKeysService,
    ) {
        super(
            { configService, httpService, apiKeysService },
            'JimengV4Provider',
        );
        this.accessKeyId = this.configService.get<string>('JIMENG_ACCESS_KEY', '');
        this.secretAccessKey = this.configService.get<string>('JIMENG_SECRET_KEY', '');
    }

    /**
     * 图像生成：调用即梦 V4 文生图接口
     * 设计意图：jimeng-4.0 较 v3 在画面细节、文字渲染方面有显著提升
     */
    async generateImage(
        prompt: string,
        options?: ImageOptions,
    ): Promise<ImageResult> {
        const creds = await this.getCredentials();
        return this.generateImageWithCredentials(prompt, options, creds);
    }

    /**
     * 以指定凭据生成图像（Task 3.3：兜底矩阵多 Key 轮换接入点）。
     * 设计意图：凭据由 AiProviderFallbackService 解密注入，本方法不再自取 Key；
     * 401/403/429 抛 AiProviderCallError 供轮换层切 Key 与冷却标记。
     */
    async generateImageWithCredentials(
        prompt: string,
        options: ImageOptions | undefined,
        creds: { accessKey: string; secretKey: string },
    ): Promise<ImageResult> {
        if (this.circuitBreaker.isOpen()) {
            throw new Error('即梦V4服务暂时不可用');
        }
        if (!creds.accessKey || !creds.secretKey) {
            throw new AiProviderCallError('jimeng', 'auth_failed');
        }

        const bodyObj: Record<string, unknown> = {
            req_key: 'jimeng_t2i_v40',
            prompt,
        };
        if (options?.negativePrompt) bodyObj.negative_prompt = options.negativePrompt;
        if (options?.referenceImage) {
            bodyObj.image_urls = [options.referenceImage];
        }

        const bodyStr = JSON.stringify(bodyObj);
        const path = '/?Action=CVSync2AsyncSubmitTask&Version=2022-08-31';

        try {
            const headers = await this.signRequest('POST', path, {
                'Content-Type': 'application/json',
            }, bodyStr, creds);

            const response = await firstValueFrom(
                this.httpService.post(`${this.baseUrl}${path}`, bodyStr, {
                    headers: { ...headers, 'Content-Type': 'application/json' },
                    // P1：图片任务提交超时 30s
                    timeout: 30000,
                }),
            );

            this.circuitBreaker.recordSuccess();
            const taskId = response.data?.data?.task_id;
            if (taskId) {
                return {
                    urls: [],
                    metadata: { taskId, async: true },
                };
            }
            const imageUrls: string[] = response.data?.data?.image_urls || [];
            return { urls: imageUrls };
        } catch (error) {
            this.circuitBreaker.recordFailure();
            throw this.toCallError('jimeng', error, '即梦V4生成');
        }
    }

    /**
     * 供应商 HTTP 错误 → 轮换判定错误（Task 3.3）。
     * 401/403 → auth_failed（Key 失效，长冷却）；429 → rate_limited（短冷却）；
     * 其余保持 formatError 原格式（provider_error，不标记冷却）。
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
     * 加载火山引擎凭据（Access Key + Secret Key）
     */
    private async getCredentials(): Promise<{ accessKey: string; secretKey: string }> {
        try {
            const keys = await this.apiKeysService.loadActiveKeysByProvider('jimeng');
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
            this.logger.warn('从数据库加载即梦Key失败，回退到环境变量');
        }
        return {
            accessKey: this.accessKeyId,
            secretKey: this.secretAccessKey,
        };
    }

    /**
     * 火山引擎 V4 鉴权签名：HMAC-SHA256
     * 设计依据：火山引擎 OpenAPI 签名规范
     *   https://www.volcengine.com/docs/6369/67269
     */
    private async signRequest(
        method: string,
        path: string,
        headers: Record<string, string>,
        body: string,
        creds: { accessKey: string; secretKey: string },
    ): Promise<Record<string, string>> {
        const timestamp = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
        const date = timestamp.split('T')[0];

        const signedHeaders: Record<string, string> = {
            ...headers,
            'X-Date': timestamp,
            'Host': 'visual.volcengineapi.com',
        };

        const canonicalHeaders = Object.keys(signedHeaders)
            .sort()
            .map(k => `${k.toLowerCase()}:${signedHeaders[k]}`)
            .join('\n');
        const signedHeaderKeys = Object.keys(signedHeaders).sort().map(k => k.toLowerCase()).join(';');

        const hashBody = crypto.createHash('sha256').update(body).digest('hex');
        const canonicalRequest = [method, path, '', canonicalHeaders, '', signedHeaderKeys, hashBody].join('\n');
        const credentialScope = `${date}/cn-north-1/cv/request`;
        const hashCanonical = crypto.createHash('sha256').update(canonicalRequest).digest('hex');
        const stringToSign = ['HMAC-SHA256', timestamp, credentialScope, hashCanonical].join('\n');

        const kDate = crypto.createHmac('sha256', creds.secretKey).update(date).digest();
        const kRegion = crypto.createHmac('sha256', kDate).update('cn-north-1').digest();
        const kService = crypto.createHmac('sha256', kRegion).update('cv').digest();
        const kSigning = crypto.createHmac('sha256', kService).update('request').digest();
        const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

        const authorization = `HMAC-SHA256 Credential=${creds.accessKey}/${credentialScope}, SignedHeaders=${signedHeaderKeys}, Signature=${signature}`;

        return {
            ...signedHeaders,
            'Authorization': authorization,
        };
    }

    /**
     * 查询异步任务结果
     *
     * 设计意图：即梦 V4 文生图为异步接口，需轮询 task_id 获取最终图片 URL
     * 信息来源：火山引擎视觉智能 CVSync2AsyncQueryTask 接口
     *   https://www.volcengine.com/docs/6791/1399418
     *
     * @returns status: done 时返回 image_urls；其他状态返回 status 字段
     */
    async queryTask(taskId: string): Promise<{
        status: 'pending' | 'processing' | 'done' | 'failed';
        urls: string[];
        errorMessage?: string;
    }> {
        const creds = await this.getCredentials();
        if (!creds.accessKey || !creds.secretKey) {
            throw new Error('即梦V4凭据未配置，无法查询任务结果');
        }

        const bodyStr = JSON.stringify({
            req_key: 'jimeng_t2i_v40',
            task_id: taskId,
        });
        const path = '/?Action=CVSync2AsyncQueryTask&Version=2022-08-31';

        try {
            const headers = await this.signRequest('POST', path, {
                'Content-Type': 'application/json',
            }, bodyStr, creds);

            const response = await firstValueFrom(
                this.httpService.post(`${this.baseUrl}${path}`, bodyStr, {
                    headers: { ...headers, 'Content-Type': 'application/json' },
                    // P1：任务状态轮询超时 15s
                    timeout: 15000,
                }),
            );

            const data = response.data?.data || {};
            const respStatus = (data.status as string) || '';
            const imageUrls: string[] = data.image_urls || [];

            // 火山引擎约定：status=done 表示完成
            if (respStatus === 'done') {
                return { status: 'done', urls: imageUrls };
            }
            if (respStatus === 'not_found' || respStatus === 'failed') {
                return {
                    status: 'failed',
                    urls: [],
                    errorMessage: (data.resp_message as string) || '即梦任务失败',
                };
            }
            // 其他状态视为进行中
            return { status: 'processing', urls: [] };
        } catch (error) {
            throw this.formatError(error, '即梦V4任务查询');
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
            pricePer1kInput: 0.12,
            pricePer1kOutput: 0,
            rateLimit: { rpm: 10, tpm: 0 },
            modality: this.modalities,
            capabilities: this.capabilities,
            status: 'active',
            docUrl: 'https://www.volcengine.com/docs/6791/1399046',
        };
    }

    async chat(prompt: string, options?: ChatOptions): Promise<string> {
        void prompt;
        void options;
        throw new Error('即梦V4不支持对话功能');
    }
}
