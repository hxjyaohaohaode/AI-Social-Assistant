import { Injectable, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { OpenAICompatibleProvider } from './openai-compatible.provider';
import { ApiKeysService } from '../../api-keys/api-keys.service';

/**
 * 智谱 GLM Provider
 *
 * 接入 glm-5.2 模型。
 * 替代即将下线的 glm-4.5。
 *
 * 信息来源：智谱 AI 官方文档 2026-07
 *   https://open.bigmodel.cn/dev/api
 */
@Injectable()
export class GlmProvider extends OpenAICompatibleProvider {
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
                vendor: 'GLM',
                providerKey: 'glm',
                apiKeyEnv: 'GLM_API_KEY',
                baseUrlEnv: 'GLM_BASE_URL',
                baseUrlDefault: 'https://open.bigmodel.cn/api/paas/v4',
                modelId: 'glm-5.2',
                contextWindow: 128000,
                pricePer1kInput: 0.01,
                pricePer1kOutput: 0.01,
                rateLimit: { rpm: 60, tpm: 60000 },
                docUrl: 'https://open.bigmodel.cn/dev/api',
                status: 'active',
                supportsStream: true,
            },
        );
    }
}
