import { Injectable, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { OpenAICompatibleProvider } from './openai-compatible.provider';
import { ApiKeysService } from '../../api-keys/api-keys.service';

/**
 * 豆包 Seed-2.1 Provider（字节跳动）
 *
 * 接入 doubao-seed-2.1-pro / doubao-seed-2.1-turbo 模型。
 * 通过火山引擎方舟平台（Volcano Engine Ark）提供 OpenAI 兼容接口。
 *
 * 信息来源：火山引擎方舟官方文档 2026-07
 *   https://www.volcengine.com/docs/82379
 */
@Injectable()
export class DoubaoProvider extends OpenAICompatibleProvider {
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
                vendor: 'Doubao',
                providerKey: 'doubao',
                apiKeyEnv: 'DOUBAO_API_KEY',
                baseUrlEnv: 'DOUBAO_BASE_URL',
                baseUrlDefault: 'https://ark.cn-beijing.volces.com/api/v3',
                modelId: 'doubao-seed-2.1-pro',
                contextWindow: 256000,
                pricePer1kInput: 0.003,
                pricePer1kOutput: 0.009,
                rateLimit: { rpm: 60, tpm: 60000 },
                docUrl: 'https://www.volcengine.com/docs/82379',
                status: 'active',
                supportsStream: true,
            },
        );
    }
}
