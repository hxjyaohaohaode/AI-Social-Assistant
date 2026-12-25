/**
 * TTS 语音合成控制器
 *
 * 设计意图：
 *   1. 路由前缀 /api/tts（全局前缀 /api + 本控制器 tts）
 *   2. 提供 POST /synthesize 接口，支持 edge/doubao/minimax 三引擎切换
 *   3. 引擎失败时由 TtsProvider 自动降级到 edge-tts 兜底
 *
 * 信息时效：截至 2026-07-18
 */
import { Controller, Post, Body, Get } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { TtsProvider } from '../providers/tts.provider';
import { TtsSynthesizeDto } from '../dto/ai-generation.dto';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../auth/decorators/permissions.decorator';

@ApiTags('TTS语音合成')
@ApiBearerAuth()
@RequirePermissions('menu:ai_studio')
@Controller('tts')
export class TtsController {
    constructor(private readonly ttsProvider: TtsProvider) { }

    @Post('synthesize')
    @ApiOperation({ summary: 'TTS语音合成（支持edge/doubao/minimax三引擎）' })
    async synthesize(
        @Body() dto: TtsSynthesizeDto,
        @CurrentUser() user: { id: string },
    ) {
        void user;
        return this.ttsProvider.synthesize(dto.text, {
            engine: dto.engine,
            voice: dto.voice,
            rate: dto.rate,
            pitch: dto.pitch,
            format: dto.format,
        });
    }

    @Get('engines')
    @ApiOperation({ summary: '获取可用TTS引擎列表及健康状态' })
    async listEngines() {
        return {
            engines: [
                {
                    key: 'edge',
                    name: 'Edge TTS',
                    description: '微软免费TTS，多语种神经网络音色',
                    available: this.ttsProvider.isEngineAvailable('edge'),
                    voices: ['zh-CN-female', 'zh-CN-male', 'en-US-female', 'en-US-male'],
                },
                {
                    key: 'doubao',
                    name: '豆包TTS',
                    description: '火山引擎语音合成大模型2.0，音质接近真人',
                    available: this.ttsProvider.isEngineAvailable('doubao'),
                    voices: ['zh-CN-female', 'zh-CN-male'],
                },
                {
                    key: 'minimax',
                    name: 'MiniMax T2A',
                    description: 'MiniMax speech-2.8-hd，支持语音克隆+情感控制',
                    available: this.ttsProvider.isEngineAvailable('minimax'),
                    voices: ['zh-CN-female', 'zh-CN-male'],
                },
            ],
        };
    }
}
