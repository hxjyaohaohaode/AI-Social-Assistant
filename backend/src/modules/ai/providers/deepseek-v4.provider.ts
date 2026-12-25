import { Injectable, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { OpenAICompatibleProvider } from './openai-compatible.provider';
import { ApiKeysService } from '../../api-keys/api-keys.service';

/**
 * DeepSeek V4 Provider
 *
 * 接入官方 deepseek-v4-pro（主力，高质量）和 deepseek-v4-flash（快速，低成本）模型。
 * 替代已弃用的 deepseek-chat / deepseek-reasoner（2026-07-24 弃用）。
 *
 * 信息来源：DeepSeek 官方公告 2026-07
 *   https://api-docs.deepseek.com/zh-cn/news
 */
@Injectable()
export class DeepSeekV4Provider extends OpenAICompatibleProvider {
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
                vendor: 'DeepSeek',
                providerKey: 'deepseek',
                apiKeyEnv: 'DEEPSEEK_API_KEY',
                baseUrlEnv: 'DEEPSEEK_BASE_URL',
                baseUrlDefault: 'https://api.deepseek.com/v1',
                modelId: 'deepseek-v4-pro',
                contextWindow: 128000,
                pricePer1kInput: 0.001,
                pricePer1kOutput: 0.002,
                rateLimit: { rpm: 60, tpm: 10000 },
                docUrl: 'https://api-docs.deepseek.com/',
                status: 'active',
                supportsStream: true,
            },
        );
    }
}
