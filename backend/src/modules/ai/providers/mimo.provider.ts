import { Injectable, Logger, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { CircuitBreaker } from '../../../common/circuit-breaker/circuit-breaker.service';
import { ApiKeysService } from '../../api-keys/api-keys.service';
import {
  AIProvider,
  ChatOptions,
  ProviderCapability,
  ProviderMetadata,
  Modality,
} from './ai-provider.interface';

export interface MiMoMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | MiMoContentPart[];
}

export interface MiMoContentPart {
  type: 'text' | 'image_url';
  text?: string;
  image_url?: { url: string };
}

export interface MiMoChatOptions {
  model?: string;
  temperature?: number;
  maxTokens?: number;
  thinking?: boolean;
}

@Injectable()
export class MiMoProvider implements AIProvider {
  private readonly logger = new Logger('MiMoProvider');
  private readonly circuitBreaker = new CircuitBreaker();
  private readonly baseUrl: string;

  readonly name = 'MiMo';
  readonly modelId = 'mimo-v2.5';
  readonly capabilities: ProviderCapability[] = ['chat', 'stream'];
  readonly modalities: Modality[] = ['text'];

  constructor(
    private readonly configService: ConfigService,
    private readonly httpService: HttpService,
    @Inject(forwardRef(() => ApiKeysService))
    private readonly apiKeysService: ApiKeysService,
  ) {
    this.baseUrl = this.configService.get<string>('MIMO_BASE_URL', 'https://api.xiaomimimo.com/v1');
  }

  private async getApiKey(): Promise<string> {
    try {
      const keys = await this.apiKeysService.loadActiveKeysByProvider('mimo');
      if (keys.length > 0) {
        const key = keys[Math.floor(Math.random() * keys.length)];
        const decrypted = await this.apiKeysService.getDecryptedKey(key.id);
        await this.apiKeysService.incrementUsage(key.id);
        return decrypted.apiKey;
      }
    } catch {
      this.logger.warn('从数据库加载MiMo Key失败，回退到环境变量');
    }
    return this.configService.get<string>('MIMO_API_KEY', '');
  }

  async chat(prompt: string, options?: ChatOptions): Promise<string> {
    const messages: MiMoMessage[] = [
      { role: 'user', content: prompt },
    ];
    const result = await this.chatWithMessages(messages, options);
    return result;
  }

  async chatWithMessages(messages: MiMoMessage[], options?: MiMoChatOptions | ChatOptions): Promise<string> {
    if (this.circuitBreaker.isOpen()) {
      throw new Error('MiMo服务暂时不可用，请稍后重试');
    }

    const apiKey = await this.getApiKey();
    if (!apiKey) {
      throw new Error('MiMo API Key未配置，请在系统设置>API密钥管理中添加MiMo API Key');
    }

    const opts = (options as MiMoChatOptions) || {};
    const body: Record<string, unknown> = {
      model: opts.model || this.modelId,
      messages,
      temperature: opts.temperature ?? 0.7,
      max_completion_tokens: opts.maxTokens || 4096,
    };

    if (opts.thinking) {
      body.thinking = { type: 'enabled' };
    }

    try {
      const response = await firstValueFrom(
        this.httpService.post(`${this.baseUrl}/chat/completions`, body, {
          headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          // P1：LLM 文本生成超时 60s
          timeout: 60000,
        }),
      );

      this.circuitBreaker.recordSuccess();

      const content = response.data?.choices?.[0]?.message?.content;
      if (!content) {
        throw new Error(`MiMo API未返回内容: ${JSON.stringify(response.data)}`);
      }
      return content;
    } catch (error) {
      this.circuitBreaker.recordFailure();
      const msg = (error as { response?: { data?: unknown } })?.response?.data || (error instanceof Error ? error.message : String(error));
      this.logger.error(`MiMo调用失败: ${JSON.stringify(msg)}`);
      throw new Error(`MiMo调用失败: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`);
    }
  }

  async optimizePrompt(
    userPrompt: string,
    mode: 'image' | 'video',
    imageUrls?: string[],
    targetDuration?: number,
  ): Promise<{ optimizedPrompt: string; segments?: string[] }> {
    const segmentHint = mode === 'video' && targetDuration && targetDuration > 15
      ? `\n\n由于目标视频时长为${targetDuration}秒，需要分段生成（每段约5-10秒），请将优化后的提示词拆分为${Math.ceil(targetDuration / 10)}个连续段落，每段描述一个场景的：\n- 首帧画面描述\n- 尾帧画面描述\n- 画面运动和变化\n- 情绪氛围\n\n确保相邻段落的尾帧与下一段的首帧自然衔接，保证视频内容连贯。输出格式：\n【第1段】\n首帧：...\n尾帧：...\n运动：...\n氛围：...\n\n【第2段】\n首帧：...（应与第1段尾帧衔接）\n尾帧：...\n运动：...\n氛围：...`
      : '';

    const contentParts: MiMoContentPart[] = [];

    if (imageUrls && imageUrls.length > 0) {
      for (const url of imageUrls) {
        contentParts.push({ type: 'image_url', image_url: { url } });
      }
    }

    contentParts.push({
      type: 'text',
      text: `你是一个专业的AI${mode === 'image' ? '图片' : '视频'}生成提示词优化专家。请将以下用户提示词优化为高质量的英文提示词，使其能够生成更精美、更符合用户意图的内容。

优化要求：
1. 保留用户原始意图的核心要素
2. 添加具体的视觉细节描述（光影、色彩、构图、材质、氛围等）
3. 使用专业摄影/电影术语增强画面感
4. 确保提示词结构清晰、层次分明
5. 输出优化后的提示词，用英文书写
6. 在提示词末尾添加质量增强词（如：masterpiece, best quality, ultra-detailed, 8K等）

用户原始提示词：${userPrompt}${segmentHint}`,
    });

    const messages: MiMoMessage[] = [
      {
        role: 'user',
        content: contentParts.length === 1 && contentParts[0].type === 'text'
          ? contentParts[0].text!
          : contentParts,
      },
    ];

    const result = await this.chatWithMessages(messages, {
      temperature: 0.8,
      maxTokens: 4096,
    });

    let segments: string[] | undefined;
    if (mode === 'video' && targetDuration && targetDuration > 15) {
      const segmentRegex = /【第\d+段】\n([\s\S]*?)(?=【第\d+段】|$)/g;
      const matches = [...result.matchAll(segmentRegex)];
      if (matches.length > 1) {
        segments = matches.map(m => m[1].trim());
      }
    }

    return {
      optimizedPrompt: result,
      segments,
    };
  }

  isAvailable(): boolean {
    return !this.circuitBreaker.isOpen();
  }

  getMetadata(): ProviderMetadata {
    return {
      vendor: 'Xiaomi',
      modelId: this.modelId,
      contextWindow: 32000,
      pricePer1kInput: 0.002,
      pricePer1kOutput: 0.006,
      rateLimit: { rpm: 60, tpm: 60000 },
      modality: this.modalities,
      capabilities: this.capabilities,
      status: 'active',
      docUrl: 'https://mimo.xiaomi.com/',
    };
  }
}
