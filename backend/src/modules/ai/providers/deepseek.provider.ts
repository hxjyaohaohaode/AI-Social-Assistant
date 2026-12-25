import { Injectable, Inject, forwardRef, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import {
  AIProvider,
  ChatOptions,
  ProviderCapability,
  ProviderMetadata,
  Modality,
} from './ai-provider.interface';
import { CircuitBreaker } from '../../../common/circuit-breaker/circuit-breaker.service';
import { ApiKeysService } from '../../api-keys/api-keys.service';

/**
 * DeepSeek 对话 Provider（兼容旧接口，仅供历史调用方使用）
 *
 * 注意：主力模型已迁移至 DeepSeekV4Provider（deepseek-v4-pro）。
 *   本类保留以兼容 chat-proxy.service.ts 的存量调用，modelId 已替换为
 *   deepseek-v4-pro。后续应统一接入 LLMRouterService 走 V4 Provider。
 *
 * 信息时效：基于 DeepSeek 官方公告，2026-07-24 起 deepseek-chat / deepseek-reasoner
 *   正式弃用，替换为 deepseek-v4-pro / deepseek-v4-flash。
 */
@Injectable()
export class DeepSeekProvider implements AIProvider {
  private readonly logger = new Logger('DeepSeekProvider');
  private readonly baseUrl: string;
  private readonly circuitBreaker = new CircuitBreaker();

  // 已下线模型引用清理：deepseek-chat → deepseek-v4-pro（主力）
  readonly name = 'DeepSeek';
  readonly modelId = 'deepseek-v4-pro';
  readonly capabilities: ProviderCapability[] = ['chat', 'stream'];
  readonly modalities: Modality[] = ['text'];

  constructor(
    private readonly configService: ConfigService,
    private readonly httpService: HttpService,
    @Inject(forwardRef(() => ApiKeysService))
    private readonly apiKeysService: ApiKeysService,
  ) {
    this.baseUrl = this.configService.get<string>(
      'DEEPSEEK_BASE_URL',
      'https://api.deepseek.com/v1',
    );
  }

  private async getApiKey(): Promise<string> {
    try {
      const keys = await this.apiKeysService.loadActiveKeysByProvider('deepseek');
      if (keys.length > 0) {
        const key = keys[Math.floor(Math.random() * keys.length)];
        const decrypted = await this.apiKeysService.getDecryptedKey(key.id);
        await this.apiKeysService.incrementUsage(key.id);
        return decrypted.apiKey || '';
      }
    } catch {
      this.logger.warn('从数据库加载DeepSeek Key失败，回退到环境变量');
    }
    return this.configService.get<string>('DEEPSEEK_API_KEY', '');
  }

  async chat(prompt: string, options?: ChatOptions): Promise<string> {
    if (this.circuitBreaker.isOpen()) {
      throw new Error('DeepSeek circuit breaker is OPEN');
    }

    const apiKey = await this.getApiKey();
    if (!apiKey) {
      throw new Error('DeepSeek API Key未配置，请在系统设置>API密钥管理中添加');
    }

    try {
      const response = await firstValueFrom(
        this.httpService.post(
          `${this.baseUrl}/chat/completions`,
          {
            model: this.modelId,
            messages: [{ role: 'user', content: prompt }],
            temperature: options?.temperature ?? 0.7,
            max_tokens: options?.maxTokens ?? 2048,
          },
          {
            headers: {
              Authorization: `Bearer ${apiKey}`,
              'Content-Type': 'application/json',
            },
            // P1：LLM 文本生成超时 60s
            timeout: 60000,
          },
        ),
      );

      this.circuitBreaker.recordSuccess();
      const content = response.data?.choices?.[0]?.message?.content;
      if (!content) {
        throw new Error('DeepSeek返回空内容');
      }
      return content;
    } catch (error) {
      this.circuitBreaker.recordFailure();
      this.logger.error(`DeepSeek调用失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /**
   * 流式对话：通过 DeepSeek stream API 逐 chunk 产出文本
   * 设计意图：用于文案生成 SSE 端点，让前端实时显示生成内容，避免 30s+ 等待
   * 实现依据：DeepSeek 官方 API 兼容 OpenAI 格式，stream:true 时返回 SSE
   * 来源：DeepSeek 官方文档 https://api-docs.deepseek.com/zh-cn/guides/streaming
   */
  async *streamChat(
    prompt: string,
    options?: ChatOptions,
  ): AsyncGenerator<string, void, unknown> {
    if (this.circuitBreaker.isOpen()) {
      throw new Error('DeepSeek circuit breaker is OPEN');
    }

    const apiKey = await this.getApiKey();
    if (!apiKey) {
      throw new Error('DeepSeek API Key未配置，请在系统设置>API密钥管理中添加');
    }

    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify({
        model: this.modelId,
        messages: [{ role: 'user', content: prompt }],
        temperature: options?.temperature ?? 0.7,
        max_tokens: options?.maxTokens ?? 2048,
        stream: true,
      }),
    });

    if (!response.ok || !response.body) {
      const errText = await response.text().catch(() => '');
      this.circuitBreaker.recordFailure();
      throw new Error(`DeepSeek流式调用失败: ${response.status} ${errText}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let hasSuccess = false;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith('data:')) continue;

          const payload = trimmed.slice('data:'.length).trim();
          if (payload === '[DONE]') {
            this.circuitBreaker.recordSuccess();
            return;
          }

          try {
            const json = JSON.parse(payload) as {
              choices?: Array<{ delta?: { content?: string } }>;
            };
            const delta = json.choices?.[0]?.delta?.content;
            if (delta) {
              hasSuccess = true;
              yield delta;
            }
          } catch {
            // 单行 JSON 解析失败不应中断整体流
          }
        }
      }

      if (hasSuccess) {
        this.circuitBreaker.recordSuccess();
      }
    } finally {
      reader.releaseLock();
    }
  }

  isAvailable(): boolean {
    return !this.circuitBreaker.isOpen();
  }

  getMetadata(): ProviderMetadata {
    return {
      vendor: 'DeepSeek',
      modelId: this.modelId,
      contextWindow: 128000,
      pricePer1kInput: 0.001,
      pricePer1kOutput: 0.002,
      rateLimit: { rpm: 60, tpm: 10000 },
      modality: this.modalities,
      capabilities: this.capabilities,
      status: 'active',
      releaseDate: '2026-07-24',
      docUrl: 'https://api-docs.deepseek.com/',
    };
  }
}
