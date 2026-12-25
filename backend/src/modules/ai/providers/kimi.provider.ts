import { Injectable, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { OpenAICompatibleProvider } from './openai-compatible.provider';
import { ApiKeysService } from '../../api-keys/api-keys.service';

/**
 * Kimi Provider（Moonshot AI）
 *
 * 接入 kimi-k2.6（通用）/ kimi-k2.7-code（编程专用）模型。
 * 替代已下线的 kimi-latest（2026-01-28 下线）。
 *
 * 信息来源：Moonshot AI 官方公告 2026-01
 *   https://platform.moonshot.cn/docs
 */
@Injectable()
export class KimiProvider extends OpenAICompatibleProvider {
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
                vendor: 'Kimi',
                providerKey: 'kimi',
                apiKeyEnv: 'KIMI_API_KEY',
                baseUrlEnv: 'KIMI_BASE_URL',
                baseUrlDefault: 'https://api.moonshot.cn/v1',
                modelId: 'kimi-k2.6',
                contextWindow: 200000,
                pricePer1kInput: 0.012,
                pricePer1kOutput: 0.012,
                rateLimit: { rpm: 60, tpm: 60000 },
                docUrl: 'https://platform.moonshot.cn/docs',
                status: 'active',
                supportsStream: true,
            },
        );
    }
}
