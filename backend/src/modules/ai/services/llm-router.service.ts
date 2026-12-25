/**
 * LLM 智能路由服务
 *
 * 设计意图：
 *   1. 多维路由：按任务类型（chat/code/vision）选择合适的 Provider
 *   2. 多模型故障切换：主模型不可用/超时/限流时自动切换到备份模型
 *   3. 优先级策略：低成本 / 高质量 / 平衡 三档，适配不同业务场景
 *   4. 路由日志：记录每次调用的任务/模型/耗时/成本/状态，供成本看板使用
 *   5. 向后兼容：保留 ModelTier 和 selectModel，旧调用方无需修改
 *
 * 信息时效：截至 2026-07-15
 */
import { Injectable, Logger } from '@nestjs/common';
import { AIProvider, ChatOptions } from '../providers/ai-provider.interface';
import { DeepSeekV4Provider } from '../providers/deepseek-v4.provider';
import { DoubaoProvider } from '../providers/doubao.provider';
import { KimiProvider } from '../providers/kimi.provider';
import { QwenProvider } from '../providers/qwen.provider';
import { GlmProvider } from '../providers/glm.provider';
import { SparkProvider } from '../providers/spark.provider';
import { HunyuanProvider } from '../providers/hunyuan.provider';
import { ErnieProvider } from '../providers/ernie.provider';
import { MiniMaxProvider } from '../providers/minimax.provider';
import { GlmVisionProvider } from '../providers/glm-vision.provider';
import { QwenVisionProvider } from '../providers/qwen-vision.provider';
import { DoubaoVisionProvider } from '../providers/doubao-vision.provider';

/** 旧版模型层级（向后兼容） */
export type ModelTier = 'pro' | 'flash' | 'mimo';

/** 任务类型：路由的多维选择依据 */
export type TaskType = 'chat' | 'code' | 'vision';

/** 优先级策略 */
export type PriorityStrategy = 'low-cost' | 'high-quality' | 'balanced';

/** 路由日志条目 */
interface RouteLog {
  taskType: TaskType;
  provider: string;
  model: string;
  duration: number;
  cost: number;
  status: 'success' | 'failed' | 'timeout';
  error?: string;
  timestamp: Date;
}

/** 路由器对话选项（扩展 ChatOptions，增加路由控制字段） */
export interface RouterChatOptions {
  /** 旧版层级（向后兼容，映射到 strategy） */
  tier?: ModelTier;
  /** 优先级策略（覆盖 tier） */
  strategy?: PriorityStrategy;
  /** 任务类型 */
  taskType?: TaskType;
  /** 超时（毫秒） */
  timeout?: number;
  // 以下字段透传给 Provider
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  systemPrompt?: string;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  images?: string[];
}

/** 路由调用结果 */
export interface ChatResult {
  content: string;
  model: string;
  provider: string;
  tier: ModelTier;
  duration: number;
}

@Injectable()
export class LLMRouterService {
  private readonly logger = new Logger(LLMRouterService.name);
  private readonly chatProviders: AIProvider[];
  private readonly visionProviders: AIProvider[];
  private readonly routeLogs: RouteLog[] = [];
  private readonly maxLogSize = 500;
  private readonly defaultTimeoutMs = 30000;

  constructor(
    private readonly deepseekV4: DeepSeekV4Provider,
    private readonly doubao: DoubaoProvider,
    private readonly kimi: KimiProvider,
    private readonly qwen: QwenProvider,
    private readonly glm: GlmProvider,
    private readonly spark: SparkProvider,
    private readonly hunyuan: HunyuanProvider,
    private readonly ernie: ErnieProvider,
    private readonly minimax: MiniMaxProvider,
    private readonly glmVision: GlmVisionProvider,
    private readonly qwenVision: QwenVisionProvider,
    private readonly doubaoVision: DoubaoVisionProvider,
  ) {
    // LLM 对话 Provider 按默认优先级排列
    this.chatProviders = [
      deepseekV4, doubao, kimi, qwen, glm,
      spark, hunyuan, ernie, minimax,
    ];
    this.visionProviders = [glmVision, qwenVision, doubaoVision];
  }

  /**
   * 对话调用：多维路由 + 故障切换
   * 设计意图：按 tier/strategy 选择 Provider 优先级，逐个尝试直到成功
   */
  async chat(prompt: string, options?: RouterChatOptions): Promise<ChatResult> {
    const strategy = options?.strategy || this.tierToStrategy(options?.tier || 'pro');
    const taskType: TaskType = options?.taskType || 'chat';
    const timeout = options?.timeout || this.defaultTimeoutMs;
    const providers = this.getOrderedProviders(this.chatProviders, strategy);
    return this.executeWithFailover(providers, prompt, options, timeout, taskType);
  }

  /**
   * 视觉理解：路由到支持 vision 的 Provider
   */
  async vision(
    image: string | Buffer,
    prompt: string,
    options?: { strategy?: PriorityStrategy; timeout?: number },
  ): Promise<ChatResult> {
    const strategy = options?.strategy || 'balanced';
    const timeout = options?.timeout || this.defaultTimeoutMs;
    const providers = this.getOrderedProviders(this.visionProviders, strategy);
    const chatOpts: ChatOptions = { temperature: 0.3 };

    let lastError: Error | null = null;
    for (const provider of providers) {
      if (!provider.isAvailable()) continue;
      try {
        const start = Date.now();
        const content = await this.callWithTimeout(
          (signal) => provider.vision!(image, prompt, { ...chatOpts, signal }),
          timeout,
        );
        const duration = Date.now() - start;
        this.logRoute('vision', provider, duration, 'success');
        return {
          content, model: provider.modelId,
          provider: provider.name, tier: 'pro', duration,
        };
      } catch (error) {
        lastError = error as Error;
        const status = lastError.message.includes('超时') ? 'timeout' : 'failed';
        this.logRoute('vision', provider, 0, status, lastError.message);
      }
    }
    throw new Error(`所有视觉Provider均不可用: ${lastError?.message || '未知错误'}`);
  }

  /**
   * 流式对话：委托给首个可用 Provider 的 streamChat
   */
  async *streamChat(
    prompt: string,
    options?: RouterChatOptions,
  ): AsyncGenerator<string, void, unknown> {
    const strategy = options?.strategy || this.tierToStrategy(options?.tier || 'pro');
    const providers = this.getOrderedProviders(this.chatProviders, strategy);
    const chatOpts = this.toChatOptions(options);

    for (const provider of providers) {
      if (!provider.isAvailable() || !provider.streamChat) continue;
      try {
        yield* provider.streamChat(prompt, chatOpts);
        return;
      } catch (error) {
        this.logger.warn(`Provider ${provider.name} 流式调用失败: ${(error as Error).message}`);
      }
    }
    throw new Error('所有LLM Provider流式调用均失败');
  }

  /**
   * 按优先级策略排序 Provider 列表
   * 设计意图：低成本→按价格升序；高质量→按上下文窗口降序；平衡→默认顺序
   */
  private getOrderedProviders(
    providers: AIProvider[],
    strategy: PriorityStrategy,
  ): AIProvider[] {
    const available = providers.filter((p) => p.isAvailable());
    if (strategy === 'low-cost') {
      return [...available].sort(
        (a, b) =>
          (a.getMetadata().pricePer1kInput ?? Infinity) -
          (b.getMetadata().pricePer1kInput ?? Infinity),
      );
    }
    if (strategy === 'high-quality') {
      return [...available].sort(
        (a, b) =>
          b.getMetadata().contextWindow - a.getMetadata().contextWindow,
      );
    }
    return available;
  }

  /**
   * 执行故障切换链：逐个尝试 Provider 直到成功
   * 设计意图：主模型不可用时自动降级，保证服务可用性
   */
  private async executeWithFailover(
    providers: AIProvider[],
    prompt: string,
    options: RouterChatOptions | undefined,
    timeout: number,
    taskType: TaskType,
  ): Promise<ChatResult> {
    const chatOpts = this.toChatOptions(options);
    const tier = options?.tier || 'pro';
    let lastError: Error | null = null;

    for (const provider of providers) {
      try {
        const start = Date.now();
        // P1：每次尝试创建独立的 AbortController 并把 signal 传入 Provider，
        // 超时后底层 axios 请求被真正中断（而非仅放弃等待、连接仍挂着）
        const content = await this.callWithTimeout(
          (signal) => provider.chat(prompt, { ...chatOpts, signal }),
          timeout,
        );
        const duration = Date.now() - start;
        const cost = this.estimateCost(provider, prompt, content);
        this.logRoute(taskType, provider, duration, 'success', undefined, cost);
        return {
          content, model: provider.modelId,
          provider: provider.name, tier, duration,
        };
      } catch (error) {
        lastError = error as Error;
        const status = lastError.message.includes('超时') ? 'timeout' : 'failed';
        this.logRoute(taskType, provider, 0, status, lastError.message);
        this.logger.warn(
          `Provider ${provider.name} 调用失败: ${lastError.message}，尝试降级`,
        );
      }
    }
    throw new Error(
      `所有LLM Provider均不可用: ${lastError?.message || '未知错误'}`,
    );
  }

  /**
   * 带超时的 Promise 包装（P1 升级：AbortController 真正中断请求）。
   *
   * 原实现仅 Promise.race"放弃等待"，底层 axios 请求仍继续占用连接直至上游响应。
   * 现在：超时触发 controller.abort()，signal 经 ChatOptions 传入 Provider 的
   * axios config（axios 原生支持 signal），请求被真正取消；同时保留 race 兜底，
   * 保证即使目标函数不响应 abort，超时语义也不变。计时器在 finally 中清理，避免句柄泄漏。
   */
  private async callWithTimeout<T>(
    fn: (signal: AbortSignal) => Promise<T>,
    timeoutMs: number,
  ): Promise<T> {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    try {
      return await Promise.race([
        fn(controller.signal),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`调用超时(${timeoutMs}ms)`)), timeoutMs),
        ),
      ]);
    } catch (error) {
      // 统一超时错误文案（abort 导致的 CanceledError 也归一化为"调用超时"）
      if (timedOut) {
        throw new Error(`调用超时(${timeoutMs}ms)`);
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  /** 估算调用成本（元） */
  private estimateCost(
    provider: AIProvider,
    prompt: string,
    content: string,
  ): number {
    const meta = provider.getMetadata();
    const inputCost = (meta.pricePer1kInput ?? 0) * (prompt.length / 1000);
    const outputCost = (meta.pricePer1kOutput ?? 0) * (content.length / 1000);
    return Math.round((inputCost + outputCost) * 10000) / 10000;
  }

  /** 记录路由日志到内存环形缓冲 */
  private logRoute(
    taskType: TaskType,
    provider: AIProvider,
    duration: number,
    status: RouteLog['status'],
    error?: string,
    cost = 0,
  ): void {
    this.routeLogs.push({
      taskType,
      provider: provider.name,
      model: provider.modelId,
      duration,
      cost,
      status,
      error,
      timestamp: new Date(),
    });
    if (this.routeLogs.length > this.maxLogSize) {
      this.routeLogs.shift();
    }
  }

  /** 获取路由日志（供成本看板查询） */
  getRouteLogs(limit = 100): RouteLog[] {
    return this.routeLogs.slice(-limit);
  }

  /** 获取指定任务类型的可用 Provider 列表 */
  getAvailableProviders(taskType?: TaskType): AIProvider[] {
    const list = taskType === 'vision' ? this.visionProviders : this.chatProviders;
    return list.filter((p) => p.isAvailable());
  }

  /** 旧版接口：按复杂度选择模型层级（向后兼容） */
  selectModel(complexity: 'high' | 'medium' | 'low'): ModelTier {
    const tierMap: Record<string, ModelTier> = {
      high: 'pro',
      medium: 'flash',
      low: 'mimo',
    };
    return tierMap[complexity];
  }

  /** 将旧版 tier 映射到新优先级策略 */
  private tierToStrategy(tier: ModelTier): PriorityStrategy {
    const map: Record<ModelTier, PriorityStrategy> = {
      pro: 'high-quality',
      flash: 'low-cost',
      mimo: 'balanced',
    };
    return map[tier];
  }

  /** 将路由选项转换为 Provider 的 ChatOptions */
  private toChatOptions(options?: RouterChatOptions): ChatOptions | undefined {
    if (!options) return undefined;
    return {
      temperature: options.temperature,
      topP: options.topP,
      maxTokens: options.maxTokens,
      systemPrompt: options.systemPrompt,
      history: options.history,
      images: options.images,
    };
  }
}
