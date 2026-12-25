import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { ApiKeysService } from '../../api-keys/api-keys.service';

export interface TtsOptions {
  /** 文本内容 */
  text: string;
  /** TTS 引擎：edge / dashscope / index */
  engine?: 'edge' | 'dashscope' | 'index';
  /** 语速 (0.5 - 2.0) */
  rate?: number;
  /** 音调 (-20 - 20) */
  pitch?: number;
  /** 语音角色（参考各引擎支持的音色） */
  voice?: string;
  /** 输出格式 */
  outputFormat?: 'mp3' | 'wav' | 'ogg';
}

export interface TtsResult {
  /** 音频 URL */
  audioUrl: string;
  /** 音频时长（秒） */
  duration: number;
  /** 使用的引擎 */
  engine: string;
  /** 使用的音色 */
  voice: string;
  /** 字幕时间轴（用于后续视频合成） */
  subtitles?: Array<{ text: string; start: number; end: number }>;
}

/** Edge-TTS 微软免费在线 TTS 默认音色 */
const EDGE_VOICES: Record<string, string> = {
  'zh-CN-female': 'zh-CN-XiaoxiaoNeural',
  'zh-CN-male': 'zh-CN-YunxiNeural',
  'zh-CN-xiaoyi': 'zh-CN-XiaoyiNeural',
  'zh-CN-yunjian': 'zh-CN-YunjianNeural',
  'en-US-female': 'en-US-JennyNeural',
  'en-US-male': 'en-US-GuyNeural',
  'en-GB-female': 'en-GB-SoniaNeural',
};

/** DashScope TTS 默认音色 */
const DASHSCOPE_VOICES: Record<string, string> = {
  'zh-CN-female': 'zhitian_emo',
  'zh-CN-male': 'longhua',
  'zh-CN-story': 'longxiaochun_v2',
  'en-US-female': 'lily',
};

@Injectable()
export class TtsService {
  private readonly logger = new Logger(TtsService.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly httpService: HttpService,
    private readonly apiKeysService: ApiKeysService,
  ) {}

  /** 语音合成主入口 */
  async synthesize(options: TtsOptions): Promise<TtsResult> {
    const engine = options.engine || 'edge';
    const voice = options.voice || 'zh-CN-female';

    this.logger.log(`TTS 合成请求: engine=${engine}, voice=${voice}, textLen=${options.text.length}`);

    try {
      switch (engine) {
        case 'dashscope':
          return await this.synthesizeDashScope(options);
        case 'edge':
        default:
          return await this.synthesizeEdge(options);
      }
    } catch (error) {
      this.logger.error(`TTS 合成失败 (${engine}): ${(error as Error).message}`);
      // 降级到 Edge-TTS
      if (engine !== 'edge') {
        this.logger.warn('降级到 Edge-TTS');
        try {
          return await this.synthesizeEdge(options);
        } catch (edgeError) {
          throw new Error(`TTS 所有引擎均失败: ${(edgeError as Error).message}`);
        }
      }
      throw error;
    }
  }

  /** Edge-TTS 合成（免费 Microsoft） */
  private async synthesizeEdge(options: TtsOptions): Promise<TtsResult> {
    const voiceName = EDGE_VOICES[options.voice || 'zh-CN-female'] || EDGE_VOICES['zh-CN-female'];
    const rate = options.rate ? `${((options.rate - 1) * 100).toFixed(0)}%` : '+0%';
    const pitch = options.pitch ? `${options.pitch > 0 ? '+' : ''}${options.pitch}Hz` : '+0Hz';

    // 构建 SSML
    const ssml = `
      <speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="zh-CN">
        <voice name="${voiceName}">
          <prosody rate="${rate}" pitch="${pitch}">
            ${this.escapeXml(options.text)}
          </prosody>
        </voice>
      </speak>
    `.trim();

    // 使用 edge-tts 原生协议（Microsoft Speech Service）
    const boundary = `----WebKitFormBoundary${Date.now()}`;
    const response = await firstValueFrom(
      this.httpService.post(
        `https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?VoiceName=${encodeURIComponent(voiceName)}`,
        ssml,
        {
          headers: {
            'Content-Type': 'application/ssml+xml',
            'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edge/120.0.0.0',
          },
          responseType: 'arraybuffer',
          timeout: 30000,
        },
      ),
    );

    // 将音频数据保存为可访问的 URL（这里返回 Base64 data URL）
    const audioBase64 = Buffer.from(response.data).toString('base64');
    const audioUrl = `data:audio/mp3;base64,${audioBase64}`;
    const duration = this.estimateDuration(options.text, rate);

    return {
      audioUrl,
      duration,
      engine: 'edge',
      voice: voiceName,
      subtitles: this.generateSimpleSubtitles(options.text, duration),
    };
  }

  /** DashScope TTS 合成（阿里云通义千问） */
  private async synthesizeDashScope(options: TtsOptions): Promise<TtsResult> {
    let apiKey = this.configService.get<string>('TONGYI_API_KEY', '');
    if (!apiKey) {
      const keys = await this.apiKeysService.loadActiveKeysByProvider('tongyi');
      if (keys.length > 0) {
        const decrypted = await this.apiKeysService.getDecryptedKey(keys[0].id);
        apiKey = decrypted.apiKey;
      }
    }
    if (!apiKey) {
      throw new Error('通义千问 API Key 未配置，DashScope TTS 不可用');
    }

    const voiceName = DASHSCOPE_VOICES[options.voice || 'zh-CN-female'] || DASHSCOPE_VOICES['zh-CN-female'];
    const speechRate = Math.round((options.rate || 1.0) * 100);

    const response = await firstValueFrom(
      this.httpService.post(
        'https://dashscope.aliyuncs.com/api/v1/services/aigc/text2speech/synthesis/stream',
        {
          model: 'cosyvoice-v1',
          input: { text: options.text },
          parameters: {
            voice: voiceName,
            speech_rate: speechRate,
            format: options.outputFormat || 'mp3',
          },
        },
        {
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          responseType: 'arraybuffer',
          timeout: 30000,
        },
      ),
    );

    const audioBase64 = Buffer.from(response.data).toString('base64');
    const audioUrl = `data:audio/mp3;base64,${audioBase64}`;
    const duration = this.estimateDuration(options.text, `${options.rate || 1}`);

    return {
      audioUrl,
      duration,
      engine: 'dashscope',
      voice: voiceName,
    };
  }

  /** 批量合成（用于视频分镜） */
  async synthesizeBatch(
    segments: Array<{ text: string; index: number }>,
    options?: Partial<TtsOptions>,
  ): Promise<TtsResult[]> {
    const results: TtsResult[] = [];
    for (const seg of segments) {
      const result = await this.synthesize({ ...options, text: seg.text });
      results.push(result);
    }
    return results;
  }

  // ==================== 工具方法 ====================

  /** 预估音频时长（秒），中文约 3.5 字/秒 */
  private estimateDuration(text: string, rate: string): number {
    const charsPerSecond = 3.5 * (parseFloat(rate) || 1);
    return Math.max(1, text.length / charsPerSecond);
  }

  /** 生成简单字幕（按句号/逗号分割） */
  private generateSimpleSubtitles(
    text: string,
    totalDuration: number,
  ): Array<{ text: string; start: number; end: number }> {
    const sentences = text.split(/[。，,.\n!?！？]+/).filter(Boolean);
    if (sentences.length <= 1) {
      return [{ text, start: 0, end: totalDuration }];
    }
    const charTotal = sentences.reduce((sum, s) => sum + s.length, 0);
    let currentTime = 0;
    return sentences.map((sentence) => {
      const duration = (sentence.length / charTotal) * totalDuration;
      const subtitle = { text: sentence.trim(), start: currentTime, end: currentTime + duration };
      currentTime += duration;
      return subtitle;
    });
  }

  /** XML 转义 */
  private escapeXml(text: string): string {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }
}
