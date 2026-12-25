/**
 * AI 生成统一服务
 *
 * 设计意图：
 *   1. 作为 AI 生成中心的统一入口，根据生成类型路由到对应 Provider
 *   2. 每次生成同步写入 ai_generation_history 表，覆盖全生命周期
 *   3. 文本生成支持流式输出（AsyncGenerator），用于 SSE 端点
 *   4. 成本计算：LLM 按 tokens、音视频按 seconds、图片按张数换算 cents
 *   5. 混剪任务投递到 MIXCUT_QUEUE 异步处理
 *
 * 信息时效：截至 2026-07-18
 */
import { Injectable, Logger, InternalServerErrorException, Optional } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { DeepSeekProvider } from '../../ai/providers/deepseek.provider';
import { JimengV4Provider } from '../../ai/providers/jimeng-v4.provider';
import { KlingV3Provider } from '../../ai/providers/kling-v3.provider';
import { TongyiWanxiangV2Provider } from '../../ai/providers/tongyi-wanxiang-v2.provider';
import { ChatOptions, ImageResult } from '../../ai/providers/ai-provider.interface';
import { AiProviderFallbackService } from '../../api-keys/fallback/ai-provider-fallback.service';
import { AiHistoryService } from './ai-history.service';
import { MIXCUT_QUEUE } from '../../../queue/queue-names';
import {
  GenerateTextDto,
  GenerateImageDto,
  GenerateVideoDto,
  MixcutDto,
  ViralAnalyzeDto,
} from '../dto/ai-generation.dto';

/** 生成结果统一格式 */
export interface GenerationResult {
  id: string;
  status: 'completed' | 'failed' | 'processing';
  resultType: 'text' | 'image' | 'video';
  content?: string;
  urls?: string[];
  taskId?: string;
  cost: { tokens?: number; seconds?: number; cents?: number };
  errorMessage?: string;
}

/** DeepSeek 输出 token 估算系数（中文约 3 字/token） */
const CHARS_PER_TOKEN = 3;
/** DeepSeek 每 1k token 价格（元） */
const DEEPSEEK_PRICE_PER_1K = 0.002;

@Injectable()
export class AiGenerationService {
  private readonly logger = new Logger(AiGenerationService.name);

  constructor(
    private readonly deepSeekProvider: DeepSeekProvider,
    private readonly jimengV4Provider: JimengV4Provider,
    private readonly klingV3Provider: KlingV3Provider,
    private readonly tongyiWanxiangV2Provider: TongyiWanxiangV2Provider,
    private readonly historyService: AiHistoryService,
    @InjectQueue(MIXCUT_QUEUE)
    private readonly mixcutQueue: Queue,
    // Task 3.3：AI_PROVIDER 兜底矩阵（jimeng 多 Key 轮换 + 降级 tongyi）；
    // @Optional 保持向后兼容：未注入时走原直连 provider 路径
    @Optional() private readonly aiProviderFallback?: AiProviderFallbackService,
  ) {}

  // ==================== 文本生成 ====================

  /** 一次性文本生成 */
  async generateText(dto: GenerateTextDto, userId: string): Promise<GenerationResult> {
    const history = await this.historyService.create({
      userId, provider: 'deepseek', modelName: 'deepseek-v4-pro',
      resultType: 'text', prompt: dto.prompt, parameters: dto as unknown as Record<string, unknown>,
    });

    try {
      const options = this.buildTextOptions(dto);
      const content = await this.deepSeekProvider.chat(dto.prompt, options);
      const cost = this.calcTextCost(dto.prompt, content);
      await this.historyService.complete(history.id, content, [], cost);
      return { id: history.id, status: 'completed', resultType: 'text', content, cost };
    } catch (error) {
      await this.historyService.fail(history.id, (error as Error).message);
      throw error;
    }
  }

  /**
   * 流式文本生成（AsyncGenerator，用于 SSE）
   * 设计意图：避免一次性等待 30s+，逐字产出提升感知性能
   */
  async *streamText(dto: GenerateTextDto, userId: string): AsyncGenerator<string, void, unknown> {
    const history = await this.historyService.create({
      userId, provider: 'deepseek', modelName: 'deepseek-v4-pro',
      resultType: 'text', prompt: dto.prompt, parameters: dto as unknown as Record<string, unknown>,
    });

    try {
      const options = this.buildTextOptions(dto);
      let fullContent = '';
      for await (const chunk of this.deepSeekProvider.streamChat(dto.prompt, options)) {
        fullContent += chunk;
        yield chunk;
      }
      const cost = this.calcTextCost(dto.prompt, fullContent);
      await this.historyService.complete(history.id, fullContent, [], cost);
    } catch (error) {
      await this.historyService.fail(history.id, (error as Error).message);
      throw error;
    }
  }

  // ==================== 图片生成 ====================

  async generateImage(dto: GenerateImageDto, userId: string): Promise<GenerationResult> {
    const history = await this.historyService.create({
      userId, provider: 'jimeng', modelName: 'jimeng-4.0', resultType: 'image',
      prompt: dto.prompt, parameters: dto as unknown as Record<string, unknown>,
      negativePrompt: dto.negativePrompt,
    });

    try {
      // Task 3.3：图像能力走 AI_PROVIDER 兜底矩阵（jimeng 主 Key→备 Key→降级
      // tongyi→明确失败；requestId 幂等防重复计费）。未注入矩阵时走原直连路径。
      const result = this.aiProviderFallback
        ? await this.generateImageWithFallback(dto, userId)
        : await this.jimengV4Provider.generateImage(dto.prompt, {
            negativePrompt: dto.negativePrompt,
            referenceImage: dto.referenceImageUrl,
            n: dto.n,
          });

      const taskId = result.metadata?.taskId as string | undefined;
      const urls = result.urls || [];

      if (taskId && urls.length === 0) {
        await this.historyService.markProcessing(history.id, { taskId, ...dto as unknown as Record<string, unknown> });
        return {
          id: history.id, status: 'processing', resultType: 'image', taskId,
          cost: { cents: 0.12 * (dto.n || 1) },
        };
      }

      const cost = { cents: 0.12 * (urls.length || 1) };
      await this.historyService.complete(history.id, '', urls, cost);
      return { id: history.id, status: 'completed', resultType: 'image', urls, cost };
    } catch (error) {
      await this.historyService.fail(history.id, (error as Error).message);
      throw error;
    }
  }

  /**
   * 图像生成兜底矩阵执行（Task 3.3）：jimeng（主）→ tongyi（降级），
   * 供应商执行器以注入凭据调用（支持同供应商多 Key 轮换）；
   * 全链失败抛明确错误（含"无具备该能力的可用供应商"语义，不静默换模型）。
   */
  private async generateImageWithFallback(
    dto: GenerateImageDto,
    userId: string,
  ): Promise<ImageResult> {
    const outcome = await this.aiProviderFallback!.execute<ImageResult>({
      capability: 'image',
      userId,
      requestId: dto.requestId,
      executors: {
        jimeng: (ctx) =>
          this.jimengV4Provider.generateImageWithCredentials(
            dto.prompt,
            {
              negativePrompt: dto.negativePrompt,
              referenceImage: dto.referenceImageUrl,
              n: dto.n,
            },
            { accessKey: ctx.apiKey, secretKey: ctx.apiSecret ?? '' },
          ),
        tongyi: (ctx) =>
          this.tongyiWanxiangV2Provider.generateImageWithCredentials(
            dto.prompt,
            { negativePrompt: dto.negativePrompt, n: dto.n },
            ctx.apiKey,
          ),
      },
    });
    if (outcome.success && outcome.value) {
      return outcome.value;
    }
    throw new InternalServerErrorException(
      `图像生成失败：${outcome.error?.message ?? 'unknown'}`,
    );
  }

  /** 查询即梦图片任务结果 */
  async queryImageTask(taskId: string): Promise<GenerationResult> {
    const result = await this.jimengV4Provider.queryTask(taskId);
    if (result.status === 'done') {
      const cost = { cents: 0.12 * (result.urls.length || 1) };
      return { id: '', status: 'completed', resultType: 'image', urls: result.urls, cost };
    }
    if (result.status === 'failed') {
      return { id: '', status: 'failed', resultType: 'image', urls: [], cost: { cents: 0 }, errorMessage: result.errorMessage };
    }
    return { id: '', status: 'processing', resultType: 'image', urls: [], cost: { cents: 0 } };
  }

  // ==================== 视频生成 ====================

  async generateVideo(dto: GenerateVideoDto, userId: string): Promise<GenerationResult> {
    const history = await this.historyService.create({
      userId, provider: 'kling', modelName: 'kling-v3', resultType: 'video',
      prompt: dto.prompt, parameters: dto as unknown as Record<string, unknown>,
    });

    try {
      const result = await this.klingV3Provider.generateVideo(dto.prompt, {
        duration: dto.duration,
        referenceImage: dto.referenceImageUrl,
      });

      const taskId = result.metadata?.taskId as string;
      if (!taskId) throw new Error('可灵未返回 task_id');

      await this.historyService.markProcessing(history.id, { taskId, ...dto as unknown as Record<string, unknown> });
      return {
        id: history.id, status: 'processing', resultType: 'video', taskId,
        cost: { seconds: dto.duration || 5, cents: 0.5 * (dto.duration || 5) },
      };
    } catch (error) {
      await this.historyService.fail(history.id, (error as Error).message);
      throw error;
    }
  }

  /** 查询可灵视频任务结果 */
  async queryVideoTask(taskId: string): Promise<GenerationResult> {
    const result = await this.klingV3Provider.queryTask(taskId);
    if (result.status === 'succeed') {
      return {
        id: '', status: 'completed', resultType: 'video',
        urls: result.videoUrl ? [result.videoUrl] : [],
        cost: { seconds: result.duration || 5 },
      };
    }
    if (result.status === 'failed') {
      return { id: '', status: 'failed', resultType: 'video', urls: [], cost: { cents: 0 }, errorMessage: result.errorMessage };
    }
    return { id: '', status: 'processing', resultType: 'video', urls: [], cost: { cents: 0 } };
  }

  // ==================== 混剪 ====================

  /**
   * 混剪任务：投递到 MIXCUT_QUEUE 异步处理
   * 设计意图：FFmpeg 拼接耗时长，必须异步执行避免阻塞请求
   */
  async mixcut(dto: MixcutDto, userId: string): Promise<{ taskId: string; status: string }> {
    const job = await this.mixcutQueue.add('mixcut', {
      assetIds: dto.assetIds,
      style: dto.style,
      count: dto.count || 1,
      userId,
    });
    this.logger.log(`混剪任务已投递: jobId=${job.id}, assets=${dto.assetIds.length}`);
    return { taskId: job.id || '', status: 'queued' };
  }

  // ==================== 爆款分析 ====================

  /**
   * 爆款结构分析：调用 DeepSeek 解析内容的爆款元素
   * 设计意图：用 LLM 提取标题钩子、节奏、情绪、结构等可复用模板
   */
  async viralAnalyze(dto: ViralAnalyzeDto, userId: string): Promise<GenerationResult> {
    const prompt = this.buildViralPrompt(dto.contentUrl, dto.platform || 'douyin');
    const history = await this.historyService.create({
      userId, provider: 'deepseek', modelName: 'deepseek-v4-pro',
      resultType: 'text', prompt, parameters: dto as unknown as Record<string, unknown>,
    });

    try {
      const content = await this.deepSeekProvider.chat(prompt, {
        temperature: 0.4,
        maxTokens: 2048,
        systemPrompt: '你是爆款内容分析专家，从钩子、节奏、情绪、结构、视觉五个维度输出 JSON。',
      });
      const cost = this.calcTextCost(prompt, content);
      await this.historyService.complete(history.id, content, [], cost);
      return { id: history.id, status: 'completed', resultType: 'text', content, cost };
    } catch (error) {
      await this.historyService.fail(history.id, (error as Error).message);
      throw error;
    }
  }

  // ==================== 私有工具方法 ====================

  private buildTextOptions(dto: GenerateTextDto): ChatOptions {
    const options: ChatOptions = {
      temperature: dto.temperature ?? 0.7,
      maxTokens: dto.maxTokens ?? 2048,
    };
    if (dto.systemPrompt) options.systemPrompt = dto.systemPrompt;
    return options;
  }

  /** 估算 token 数并计算成本 */
  private calcTextCost(prompt: string, content: string): { tokens: number; cents: number } {
    const tokens = Math.ceil((prompt.length + content.length) / CHARS_PER_TOKEN);
    return { tokens, cents: Math.round(tokens * DEEPSEEK_PRICE_PER_1K / 10) / 100 };
  }

  /** 构建爆款分析 prompt */
  private buildViralPrompt(contentUrl: string, platform: string): string {
    return `请分析以下${platform}平台内容的爆款结构：${contentUrl}

输出 JSON 格式，包含以下字段：
{
  "hook": "前3秒钩子分析",
  "rhythm": "节奏分析（开头/发展/高潮/结尾）",
  "emotion": "情绪曲线",
  "structure": "结构模板（可复用骨架）",
  "visual": "视觉元素（镜头/字幕/特效）",
  "replicable_points": ["可复用要点1", "可复用要点2"]
}`;
  }
}
