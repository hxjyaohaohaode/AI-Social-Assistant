import { Injectable, Logger, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { CircuitBreaker } from '../../../common/circuit-breaker/circuit-breaker.service';
import { ApiKeysService } from '../../api-keys/api-keys.service';
import {
  AIProvider,
  ChatOptions,
  ImageOptions,
  ImageResult,
  ProviderCapability,
  ProviderMetadata,
  Modality,
} from './ai-provider.interface';

@Injectable()
export class TongyiWanxiangProvider implements AIProvider {
  private readonly logger = new Logger('TongyiWanxiangProvider');
  private readonly baseUrl: string;
  private readonly circuitBreaker = new CircuitBreaker();

  readonly name = '通义万相';
  readonly modelId = 'wanxiang-2.1';
  readonly capabilities: ProviderCapability[] = ['image-gen'];
  readonly modalities: Modality[] = ['image'];

  constructor(
    private readonly configService: ConfigService,
    private readonly httpService: HttpService,
    @Inject(forwardRef(() => ApiKeysService))
    private readonly apiKeysService: ApiKeysService,
  ) {
    this.baseUrl = this.configService.get<string>(
      'TONGYI_BASE_URL',
      'https://dashscope.aliyuncs.com/api/v1',
    );
  }

  private async getApiKey(): Promise<string> {
    try {
      const keys = await this.apiKeysService.loadActiveKeysByProvider('tongyi');
      if (keys.length > 0) {
        const key = keys[Math.floor(Math.random() * keys.length)];
        const decrypted = await this.apiKeysService.getDecryptedKey(key.id);
        await this.apiKeysService.incrementUsage(key.id);
        return decrypted.apiKey;
      }
    } catch {
      this.logger.warn('从数据库加载通义万相Key失败，回退到环境变量');
    }
    return this.configService.get<string>('TONGYI_API_KEY', '');
  }

  /**
   * 提交通义万相异步生图任务（P1 修复：不再内部阻塞轮询）。
   * 返回真实 task_id，由调用方（ImageGenerationService）按需轮询 queryTask。
   */
  async submitAsyncImageTask(
    prompt: string,
    options?: ImageOptions,
  ): Promise<{ taskId: string }> {
    if (this.circuitBreaker.isOpen()) {
      throw new Error('通义万相服务暂时不可用');
    }

    const apiKey = await this.getApiKey();
    if (!apiKey) {
      throw new Error('通义万相API Key未配置，请在系统设置>API密钥管理中添加');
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
      const taskId = response.data?.output?.task_id;
      if (!taskId) {
        throw new Error(`通义万相未返回 task_id: ${JSON.stringify(response.data?.output)}`);
      }
      return { taskId };
    } catch (error) {
      this.circuitBreaker.recordFailure();
      this.logger.error(`通义万相任务提交失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /**
   * 查询异步任务状态（P1 新增）。
   * DashScope 状态 → 统一状态映射：PENDING→submitted, RUNNING→running,
   * SUCCEEDED→succeeded, FAILED/CANCELED/UNKNOWN→failed。禁止伪造 completed。
   */
  async queryTask(taskId: string): Promise<{
    taskId: string;
    status: 'submitted' | 'running' | 'succeeded' | 'failed';
    urls: string[];
    error?: string;
  }> {
    const apiKey = await this.getApiKey();
    if (!apiKey) {
      throw new Error('通义万相API Key未配置，请在系统设置>API密钥管理中添加');
    }

    try {
      const response = await firstValueFrom(
        this.httpService.get(`${this.baseUrl}/tasks/${taskId}`, {
          headers: { Authorization: `Bearer ${apiKey}` },
          // P1：轮询查询超时 15s
          timeout: 15000,
        }),
      );
      this.circuitBreaker.recordSuccess();

      const output = response.data?.output ?? {};
      const dashscopeStatus = output.task_status as string | undefined;
      const urls: string[] =
        (output.results as Array<{ url?: string }> | undefined)?.map((r) => r.url).filter((u): u is string => !!u) || [];

      let status: 'submitted' | 'running' | 'succeeded' | 'failed';
      switch (dashscopeStatus) {
        case 'PENDING':
          status = 'submitted';
          break;
        case 'RUNNING':
          status = 'running';
          break;
        case 'SUCCEEDED':
          status = 'succeeded';
          break;
        case 'FAILED':
        case 'CANCELED':
        case 'UNKNOWN':
          status = 'failed';
          break;
        default:
          status = 'submitted';
      }

      return {
        taskId,
        status,
        urls,
        error: status === 'failed' ? String(output.message ?? dashscopeStatus) : undefined,
      };
    } catch (error) {
      this.circuitBreaker.recordFailure();
      throw error;
    }
  }

  async generateImage(
    prompt: string,
    options?: ImageOptions,
  ): Promise<ImageResult> {
    if (this.circuitBreaker.isOpen()) {
      throw new Error('通义万相服务暂时不可用');
    }

    const apiKey = await this.getApiKey();
    if (!apiKey) {
      throw new Error('通义万相API Key未配置，请在系统设置>API密钥管理中添加');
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
        response.data?.output?.results?.map(
          (r: { url: string }) => r.url,
        ) || [];
      return { urls };
    } catch (error) {
      this.circuitBreaker.recordFailure();
      this.logger.error(`通义万相生成失败: ${(error as Error).message}`);
      throw error;
    }
  }

  private async pollAsyncResult(taskId: string, apiKey: string): Promise<string[]> {
    const maxAttempts = 30;
    const interval = 5000;

    for (let i = 0; i < maxAttempts; i++) {
      await new Promise((resolve) => setTimeout(resolve, interval));

      const response = await firstValueFrom(
        this.httpService.get(
          `${this.baseUrl}/tasks/${taskId}`,
          {
            headers: {
              Authorization: `Bearer ${apiKey}`,
            },
            // P1：轮询查询超时 15s
            timeout: 15000,
          },
        ),
      );

      const status = response.data?.output?.task_status;
      if (status === 'SUCCEEDED') {
        const urls: string[] =
          response.data?.output?.results?.map(
            (r: { url: string }) => r.url,
          ) || [];
        return urls;
      }
      if (status === 'FAILED') {
        throw new Error(`通义万相异步任务失败: ${response.data?.output?.message}`);
      }
    }

    throw new Error('通义万相异步任务超时');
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
    throw new Error('通义万相不支持对话功能');
  }
}
