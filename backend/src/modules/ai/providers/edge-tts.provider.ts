/**
 * Edge TTS Provider（免费本地语音合成）
 *
 * 设计意图：
 *   1. 基于 Microsoft Edge 浏览器的 Read Aloud 功能，通过 WebSocket 协议
 *      连接 Microsoft Speech 服务，无需 API Key，零成本。
 *   2. 支持多种中文/英文/日文等神经网络音色，音质接近 Azure 付费服务。
 *   3. 作为 TTS 的兜底方案：当豆包/MiniMax 等付费 TTS 不可用或配额耗尽时，
 *      自动降级到 Edge TTS 保证基本可用性。
 *
 * 协议说明：
 *   - 连接：wss://speech.platform.bing.com/...?TrustedClientToken={token}
 *   - 发送：speech.config（音频格式配置）+ sssynth（SSML 文本）
 *   - 接收：binary（音频数据，前 2 字节为协议头）+ text（Path:turn.end 结束标记）
 *
 * 依赖：Node.js 22+ 内置 WebSocket（实验性）
 *
 * 信息来源：edge-tts Python 库逆向工程，非官方 API
 */
import { Injectable, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { randomUUID } from 'crypto';
import { BaseProvider } from './base.provider';
import {
    AIProvider,
    ChatOptions,
    TtsOptions,
    AudioResult,
    ProviderCapability,
    ProviderMetadata,
    Modality,
} from './ai-provider.interface';
import { ApiKeysService } from '../../api-keys/api-keys.service';

/** WebSocket 消息事件的最小类型定义，避免使用 any */
interface WSMessageData {
    data: ArrayBuffer | string;
}

@Injectable()
export class EdgeTtsProvider extends BaseProvider implements AIProvider {
    private readonly wsBaseUrl =
        'wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1';
    /** Edge TTS 公共信任令牌（非密钥，来自 Edge 浏览器扩展公开值） */
    private readonly trustedToken = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';

    readonly name = 'Edge TTS';
    readonly modelId = 'edge-tts';
    readonly capabilities: ProviderCapability[] = ['tts'];
    readonly modalities: Modality[] = ['audio'];

    constructor(
        configService: ConfigService,
        httpService: HttpService,
        @Inject(forwardRef(() => ApiKeysService))
        apiKeysService: ApiKeysService,
    ) {
        super({ configService, httpService, apiKeysService }, 'EdgeTtsProvider');
    }

    /**
     * 语音合成：通过 WebSocket 连接 Edge TTS 服务
     * 设计意图：免费兜底方案，不依赖外部 API Key
     */
    async synthesize(text: string, options?: TtsOptions): Promise<AudioResult> {
        if (this.circuitBreaker.isOpen()) {
            throw new Error('Edge TTS服务暂时不可用（熔断器开启）');
        }

        const voice = options?.voice || 'zh-CN-XiaoxiaoNeural';
        const format = options?.format || 'mp3';
        const rate = options?.rate ?? 0;
        const pitch = options?.pitch ?? 0;

        try {
            const audioBuffer = await this.callEdgeTts(text, voice, format, rate, pitch);
            this.circuitBreaker.recordSuccess();
            const base64 = audioBuffer.toString('base64');
            return {
                url: `data:audio/${format};base64,${base64}`,
                format,
            };
        } catch (error) {
            this.circuitBreaker.recordFailure();
            throw this.formatError(error, 'Edge TTS合成');
        }
    }

    /**
     * 执行 WebSocket 通信，收集音频二进制数据
     * 设计意图：封装 Promise 以支持 async/await 调用模式
     */
    private callEdgeTts(
        text: string,
        voice: string,
        format: string,
        rate: number,
        pitch: number,
    ): Promise<Buffer> {
        return new Promise<Buffer>((resolve, reject) => {
            const requestId = randomUUID().replace(/-/g, '');
            const url = `${this.wsBaseUrl}?TrustedClientToken=${this.trustedToken}`;

            // Node.js 22+ 内置 WebSocket（实验性）
            const ws = new WebSocket(url);
            ws.binaryType = 'arraybuffer';

            const chunks: Buffer[] = [];
            const timeoutMs = 30000;
            const timeoutHandle = setTimeout(() => {
                this.closeWebSocket(ws);
                reject(new Error(`Edge TTS合成超时(${timeoutMs}ms)`));
            }, timeoutMs);

            ws.onopen = () => {
                ws.send(this.buildConfigMessage(format));
                ws.send(this.buildSSMLMessage(requestId, text, voice, rate, pitch));
            };

            ws.onmessage = (event: WSMessageData) => {
                const data = event.data;
                if (data instanceof ArrayBuffer) {
                    // 跳过前 2 字节协议头，保留纯音频数据
                    chunks.push(Buffer.from(data).slice(2));
                } else if (
                    typeof data === 'string' &&
                    data.includes('Path:turn.end')
                ) {
                    clearTimeout(timeoutHandle);
                    this.closeWebSocket(ws);
                    resolve(Buffer.concat(chunks));
                }
            };

            ws.onerror = () => {
                clearTimeout(timeoutHandle);
                reject(new Error('Edge TTS WebSocket连接失败'));
            };
        });
    }

    /** 构建音频格式配置消息 */
    private buildConfigMessage(format: string): string {
        const outputFormat =
            format === 'wav'
                ? 'riff-24khz-16bit-mono-pcm'
                : format === 'ogg'
                    ? 'ogg-24khz-16bit-mono-opus'
                    : 'audio-24khz-48kbitrate-mono-mp3';

        const config = {
            context: {
                synthesis: {
                    audio: {
                        metadataoptions: {
                            sentenceBoundaryEnabled: 'false',
                            wordBoundaryEnabled: 'false',
                        },
                        outputFormat,
                    },
                },
            },
        };

        return (
            'Content-Type:application/json; charset=utf-8\r\n' +
            'Path:speech.config\r\n\r\n' +
            JSON.stringify(config)
        );
    }

    /** 构建 SSML 语音合成消息 */
    private buildSSMLMessage(
        requestId: string,
        text: string,
        voice: string,
        rate: number,
        pitch: number,
    ): string {
        const parts = voice.split('-');
        const lang = parts.length >= 2 ? `${parts[0]}-${parts[1]}` : 'zh-CN';
        const rateStr = `${rate > 0 ? '+' : ''}${rate}%`;
        const pitchStr = `${pitch > 0 ? '+' : ''}${pitch}Hz`;
        const escapedText = text
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');

        const ssml =
            `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${lang}'>` +
            `<voice name='${voice}'>` +
            `<prosody rate='${rateStr}' pitch='${pitchStr}'>${escapedText}</prosody>` +
            `</voice></speak>`;

        return (
            `X-RequestId:${requestId}\r\n` +
            'Content-Type:application/ssml+xml\r\n' +
            'Path:sssynth\r\n\r\n' +
            ssml
        );
    }

    /** 安全关闭 WebSocket 连接 */
    private closeWebSocket(ws: WebSocket): void {
        try {
            if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
                ws.close();
            }
        } catch {
            // 忽略关闭时的异常
        }
    }

    isAvailable(): boolean {
        return !this.circuitBreaker.isOpen();
    }

    getMetadata(): ProviderMetadata {
        return {
            vendor: 'Microsoft',
            modelId: this.modelId,
            contextWindow: 0,
            pricePer1kInput: 0,
            pricePer1kOutput: 0,
            rateLimit: { rpm: 100, tpm: 0 },
            modality: this.modalities,
            capabilities: this.capabilities,
            status: 'active',
            docUrl: 'https://learn.microsoft.com/en-us/azure/ai-services/speech-service/',
        };
    }

    async chat(prompt: string, options?: ChatOptions): Promise<string> {
        void prompt;
        void options;
        throw new Error('Edge TTS不支持对话功能');
    }
}
