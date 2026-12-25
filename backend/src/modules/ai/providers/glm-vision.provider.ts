import { Injectable, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { OpenAICompatibleProvider } from './openai-compatible.provider';
import { ApiKeysService } from '../../api-keys/api-keys.service';

/**
 * 智谱 GLM Vision Provider
 *
 * 接入 glm-4.6v 视觉多模态模型，支持图像理解。
 *
 * 信息来源：智谱 AI 官方文档 2026-07
 *   https://open.bigmodel.cn/dev/api/vision
 */
@Injectable()
export class GlmVisionProvider extends OpenAICompatibleProvider {
    constructor(
        configService: ConfigService,
        httpService: HttpService,
        @Inject(forwardRef(() => ApiKeysService))
        apiKeysService: ApiKeysService,
    ) {
        super(
            configService,
            httpService,
            apiKeysService,
            {
                vendor: 'GLM-Vision',
                providerKey: 'glm',
                apiKeyEnv: 'GLM_API_KEY',
                baseUrlEnv: 'GLM_BASE_URL',
                baseUrlDefault: 'https://open.bigmodel.cn/api/paas/v4',
                modelId: 'glm-4.6v',
                contextWindow: 32000,
                pricePer1kInput: 0.05,
                pricePer1kOutput: 0.05,
                rateLimit: { rpm: 30, tpm: 30000 },
                docUrl: 'https://open.bigmodel.cn/dev/api/vision',
                status: 'active',
                supportsStream: true,
                supportsVision: true,
            },
        );
    }
}
