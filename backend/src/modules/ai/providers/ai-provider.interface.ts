/**
 * AI Provider 统一接口契约
 *
 * 设计意图：
 *   1. 将原仅支持 chat + isAvailable 的两方法接口，扩展为支持流式、多模态、
 *      图像/视频/语音生成、ASR 转写、Vision 视觉理解的完整能力矩阵。
 *   2. 通过 capabilities 与 modalities 双维度描述 Provider 能力，便于
 *      LLMRouterService 进行多维智能路由（按任务类型匹配 Provider）。
 *   3. 所有可选能力用 `?` 标注，避免强迫专用 Provider（如纯 TTS）实现无关方法。
 *   4. ProviderMetadata 携带价格、限速、上下文窗口等元信息，供成本看板与
 *      故障切换服务做精细化决策（如配额耗尽时切换到低成本备份模型）。
 *
 * 信息时效：截至 2026-07-15，基于各厂商官方文档核查
 */

/** 模态：Provider 输入/输出所涉及的内容形态 */
export type Modality = 'text' | 'image' | 'video' | 'audio' | 'multimodal';

/** 能力清单：Provider 可执行的功能类别 */
export type ProviderCapability =
  | 'chat'
  | 'stream'
  | 'vision'
  | 'image-gen'
  | 'video-gen'
  | 'tts'
  | 'asr'
  | 'embedding';

/** 对话调用可选参数 */
export interface ChatOptions {
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  systemPrompt?: string;
  /** 历史对话，按时间顺序排列 */
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  /** 多模态输入：base64 字符串或可访问 URL */
  images?: string[];
  /**
   * 中断信号（P1）：由 LLMRouterService.callWithTimeout 通过 AbortController 创建，
   * 超时时 abort，使底层 axios/fetch 请求真正中断而非仅放弃等待。
   */
  signal?: AbortSignal;
}

/** 图像生成可选参数 */
export interface ImageOptions {
  size?:
    | 'square_hd'
    | 'square'
    | 'portrait_4_3'
    | 'landscape_4_3'
    | 'portrait_16_9'
    | 'landscape_16_9';
  style?: string;
  n?: number;
  negativePrompt?: string;
  /** 图生图模式下的参考图 URL 或 base64 */
  referenceImage?: string;
}

/** 视频生成可选参数 */
export interface VideoOptions {
  duration?: number;
  resolution?: '480p' | '720p' | '1080p';
  fps?: number;
  /** 图生视频参考图 */
  referenceImage?: string;
  /** 视频生视频参考视频 */
  referenceVideo?: string;
}

/** TTS 语音合成可选参数 */
export interface TtsOptions {
  voice?: string;
  rate?: number;
  pitch?: number;
  format?: 'mp3' | 'wav' | 'ogg';
}

/** ASR 语音识别可选参数 */
export interface AsrOptions {
  language?: string;
  format?: 'json' | 'text' | 'srt';
}

/** 图像生成结果 */
export interface ImageResult {
  urls: string[];
  revisedPrompt?: string;
  metadata?: Record<string, unknown>;
}

/** 视频生成结果 */
export interface VideoResult {
  url: string;
  coverUrl?: string;
  duration?: number;
  metadata?: Record<string, unknown>;
}

/** 语音合成结果 */
export interface AudioResult {
  url: string;
  format: string;
  duration?: number;
}

/** Provider 元信息：供路由与成本看板使用 */
export interface ProviderMetadata {
  vendor: string;
  modelId: string;
  /** 上下文窗口 token 数 */
  contextWindow: number;
  /** 每 1k 输入 token 价格（元） */
  pricePer1kInput?: number;
  /** 每 1k 输出 token 价格（元） */
  pricePer1kOutput?: number;
  /** 限流配置 */
  rateLimit?: { rpm: number; tpm: number };
  modality: Modality[];
  capabilities: ProviderCapability[];
  status: 'active' | 'deprecated' | 'beta';
  releaseDate?: string;
  docUrl?: string;
}

/**
 * AI Provider 统一接口
 *
 * 必需方法：chat / isAvailable / getMetadata
 * 可选方法：streamChat / generateImage / generateVideo / synthesize / transcribe / vision
 *
 * 注意：专用 Provider（如纯图像生成 Provider）的 chat 方法可抛出
 *       "不支持对话功能" 错误，但必须实现以满足接口契约。
 */
export interface AIProvider {
  /** 提供商可读名称，用于日志与 UI 展示 */
  readonly name: string;
  /** 模型 ID，对应厂商官方模型标识 */
  readonly modelId: string;
  /** 能力清单，路由服务据此筛选 */
  readonly capabilities: ProviderCapability[];
  /** 支持的模态清单 */
  readonly modalities: Modality[];

  /** 一次性对话，返回完整文本 */
  chat(prompt: string, options?: ChatOptions): Promise<string>;

  /** 流式对话，逐 chunk 产出文本（用于 SSE 场景） */
  streamChat?(prompt: string, options?: ChatOptions): AsyncGenerator<string>;

  /** 图像生成 */
  generateImage?(prompt: string, options?: ImageOptions): Promise<ImageResult>;

  /** 视频生成 */
  generateVideo?(prompt: string, options?: VideoOptions): Promise<VideoResult>;

  /** 语音合成 */
  synthesize?(text: string, options?: TtsOptions): Promise<AudioResult>;

  /** 语音识别 */
  transcribe?(audio: Buffer, options?: AsrOptions): Promise<string>;

  /** 视觉理解：根据图片回答问题 */
  vision?(
    image: string | Buffer,
    prompt: string,
    options?: ChatOptions,
  ): Promise<string>;

  /** 健康检查：是否可调用（含熔断器状态、API Key 是否配置等） */
  isAvailable(): boolean;

  /** 返回模型元信息 */
  getMetadata(): ProviderMetadata;
}
