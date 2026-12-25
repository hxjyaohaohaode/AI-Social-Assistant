import { Injectable, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { OpenAICompatibleProvider } from './openai-compatible.provider';
import { ApiKeysService } from '../../api-keys/api-keys.service';

/**
 * 通义千问 Qwen3.7-max Provider（阿里云）
 *
 * 接入 qwen3.7-max 模型。
 * 通过阿里云 DashScope OpenAI 兼容模式提供接口。
 *
 * 信息来源：阿里云 DashScope 官方文档 2026-07
 *   https://help.aliyun.com/zh/dashscope/developer-reference/
 */
@Injectable()
export class QwenProvider extends OpenAICompatibleProvider {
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
                vendor: 'Qwen',
                providerKey: 'qwen',
                apiKeyEnv: 'QWEN_API_KEY',
                baseUrlEnv: 'QWEN_BASE_URL',
                baseUrlDefault: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
                modelId: 'qwen3.7-max',
                contextWindow: 128000,
                pricePer1kInput: 0.02,
                pricePer1kOutput: 0.06,
                rateLimit: { rpm: 60, tpm: 60000 },
                docUrl: 'https://help.aliyun.com/zh/dashscope/developer-reference/',
                status: 'active',
                supportsStream: true,
            },
        );
    }
}
