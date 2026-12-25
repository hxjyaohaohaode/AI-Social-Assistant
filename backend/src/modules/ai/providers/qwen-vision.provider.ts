import { Injectable, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { OpenAICompatibleProvider } from './openai-compatible.provider';
import { ApiKeysService } from '../../api-keys/api-keys.service';

/**
 * 通义千问 Qwen Vision Provider
 *
 * 接入 qwen-vl-max 视觉多模态模型，支持图像理解。
 *
 * 信息来源：阿里云 DashScope 官方文档 2026-07
 *   https://help.aliyun.com/zh/dashscope/developer-reference/qwen-vl-api
 */
@Injectable()
export class QwenVisionProvider extends OpenAICompatibleProvider {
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
                vendor: 'Qwen-Vision',
                providerKey: 'qwen',
                apiKeyEnv: 'QWEN_API_KEY',
                baseUrlEnv: 'QWEN_BASE_URL',
                baseUrlDefault: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
                modelId: 'qwen-vl-max',
                contextWindow: 32000,
                pricePer1kInput: 0.02,
                pricePer1kOutput: 0.06,
                rateLimit: { rpm: 30, tpm: 30000 },
                docUrl: 'https://help.aliyun.com/zh/dashscope/developer-reference/qwen-vl-api',
                status: 'active',
                supportsStream: true,
                supportsVision: true,
            },
        );
    }
}
