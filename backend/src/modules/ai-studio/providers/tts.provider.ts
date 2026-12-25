/**
 * TTS 统一接口 Provider
 *
 * 设计意图：
 *   1. 封装 edge-tts / doubao-tts / minimax-t2a 三个底层 Provider，
 *      对外暴露统一 synthesize() 接口，简化 Service 层调用
 *   2. 引擎选择策略：
 *      - 用户显式指定 engine 时按指定引擎调用
 *      - 主引擎失败时自动降级到 edge-tts 兜底（免费、稳定）
 *   3. 默认音色表统一管理，避免散落在各 Provider 中
 *
 * 信息时效：截至 2026-07-18
 */
import { Injectable, Logger } from '@nestjs/common';
import { EdgeTtsProvider } from '../../ai/providers/edge-tts.provider';
import { DoubaoTtsProvider } from '../../ai/providers/doubao-tts.provider';
import { MiniMaxT2AProvider } from '../../ai/providers/minimax-t2a.provider';
import { AudioResult, TtsOptions } from '../../ai/providers/ai-provider.interface';

/** TTS 引擎类型 */
export type TtsEngine = 'edge' | 'doubao' | 'minimax';

/** TTS 合成结果（与 AudioResult 兼容，增加 engine 字段便于追踪） */
export interface TtsUnifiedResult extends AudioResult {
  engine: TtsEngine;
  voice: string;
}

/** 默认音色映射：用户友好名 → 各引擎实际音色 ID */
const DEFAULT_VOICES: Record<TtsEngine, Record<string, string>> = {
  edge: {
    'zh-CN-female': 'zh-CN-XiaoxiaoNeural',
    'zh-CN-male': 'zh-CN-YunxiNeural',
    'en-US-female': 'en-US-JennyNeural',
    'en-US-male': 'en-US-GuyNeural',
  },
  doubao: {
    'zh-CN-female': 'zh_female_vv_bigtts',
    'zh-CN-male': 'zh_male_M392_concentration_wvae',
  },
  minimax: {
    'zh-CN-female': 'female-shaonv',
    'zh-CN-male': 'male-qn-qingse',
  },
};

@Injectable()
export class TtsProvider {
  private readonly logger = new Logger(TtsProvider.name);

  constructor(
    private readonly edgeTts: EdgeTtsProvider,
    private readonly doubaoTts: DoubaoTtsProvider,
    private readonly minimaxTts: MiniMaxT2AProvider,
  ) {}

  /**
   * 统一 TTS 合成入口
   *
   * @param text 待合成文本
   * @param options 合成参数（可选 engine 指定引擎）
   * @returns 合成结果，含 data URL 音频和元信息
   */
  async synthesize(text: string, options?: TtsOptions & { engine?: TtsEngine }): Promise<TtsUnifiedResult> {
    const engine = options?.engine || 'edge';
    const voice = this.resolveVoice(engine, options?.voice);

    try {
      const result = await this.callEngine(engine, text, { ...options, voice });
      return { ...result, engine, voice };
    } catch (error) {
      this.logger.warn(`TTS 引擎 ${engine} 失败: ${(error as Error).message}`);

      // 非边缘引擎失败时降级到 edge-tts 兜底
      if (engine !== 'edge') {
        this.logger.warn(`降级到 edge-tts 兜底`);
        try {
          const fallbackVoice = this.resolveVoice('edge', options?.voice);
          const fallbackResult = await this.callEngine('edge', text, { ...options, voice: fallbackVoice });
          return { ...fallbackResult, engine: 'edge', voice: fallbackVoice };
        } catch (fallbackError) {
          throw new Error(
            `TTS 所有引擎均失败: 主引擎 ${engine} 错误=${(error as Error).message}; 兜底 edge 错误=${(fallbackError as Error).message}`,
          );
        }
      }
      throw error;
    }
  }

  /** 调用指定引擎的 synthesize */
  private async callEngine(
    engine: TtsEngine,
    text: string,
    options: TtsOptions,
  ): Promise<AudioResult> {
    switch (engine) {
      case 'doubao':
        return this.doubaoTts.synthesize(text, options);
      case 'minimax':
        return this.minimaxTts.synthesize(text, options);
      case 'edge':
      default:
        return this.edgeTts.synthesize(text, options);
    }
  }

  /** 解析音色：用户传别名时映射为引擎实际音色 ID，已是实际音色时原样返回 */
  private resolveVoice(engine: TtsEngine, voice?: string): string {
    if (!voice) {
      return DEFAULT_VOICES[engine]['zh-CN-female'];
    }
    return DEFAULT_VOICES[engine][voice] || voice;
  }

  /** 检查指定引擎是否可用（熔断器未开启） */
  isEngineAvailable(engine: TtsEngine): boolean {
    switch (engine) {
      case 'doubao':
        return this.doubaoTts.isAvailable();
      case 'minimax':
        return this.minimaxTts.isAvailable();
      case 'edge':
      default:
        return this.edgeTts.isAvailable();
    }
  }
}
