import { Injectable, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { OpenAICompatibleProvider } from './openai-compatible.provider';
import { ApiKeysService } from '../../api-keys/api-keys.service';

/**
 * MiniMax Provider
 *
 * 接入 minimax-m3 模型。
 * 通过 MiniMax OpenAI 兼容接口提供。
 *
 * 信息来源：MiniMax 官方文档 2026-07
 *   https://platform.minimaxi.com/document/OpenAI%20compatible
 */
@Injectable()
export class MiniMaxProvider extends OpenAICompatibleProvider {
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
                vendor: 'MiniMax',
                providerKey: 'minimax',
                apiKeyEnv: 'MINIMAX_API_KEY',
                baseUrlEnv: 'MINIMAX_BASE_URL',
                baseUrlDefault: 'https://api.minimaxi.com/v1',
                modelId: 'minimax-m3',
                contextWindow: 200000,
                pricePer1kInput: 0.01,
                pricePer1kOutput: 0.01,
                rateLimit: { rpm: 60, tpm: 60000 },
                docUrl: 'https://platform.minimaxi.com/document/OpenAI%20compatible',
                status: 'active',
                supportsStream: true,
            },
        );
    }
}
