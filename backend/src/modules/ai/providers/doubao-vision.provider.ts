import { Injectable, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { OpenAICompatibleProvider } from './openai-compatible.provider';
import { ApiKeysService } from '../../api-keys/api-keys.service';

/**
 * 豆包 Vision Provider（字节跳动）
 *
 * 接入 doubao-seed-1.6-vision 视觉多模态模型，支持图像理解。
 *
 * 信息来源：火山引擎方舟官方文档 2026-07
 *   https://www.volcengine.com/docs/82379/vision
 */
@Injectable()
export class DoubaoVisionProvider extends OpenAICompatibleProvider {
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
                vendor: 'Doubao-Vision',
                providerKey: 'doubao',
                apiKeyEnv: 'DOUBAO_API_KEY',
                baseUrlEnv: 'DOUBAO_BASE_URL',
                baseUrlDefault: 'https://ark.cn-beijing.volces.com/api/v3',
                modelId: 'doubao-seed-1.6-vision',
                contextWindow: 32000,
                pricePer1kInput: 0.003,
                pricePer1kOutput: 0.009,
                rateLimit: { rpm: 30, tpm: 30000 },
                docUrl: 'https://www.volcengine.com/docs/82379/vision',
                status: 'active',
                supportsStream: true,
                supportsVision: true,
            },
        );
    }
}
