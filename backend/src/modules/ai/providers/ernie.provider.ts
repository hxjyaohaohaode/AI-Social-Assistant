import { Injectable, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { OpenAICompatibleProvider } from './openai-compatible.provider';
import { ApiKeysService } from '../../api-keys/api-keys.service';

/**
 * 百度文心 ERNIE Provider
 *
 * 接入 ernie-5.1 模型。
 * 通过百度千帆大模型平台 OpenAI 兼容接口提供。
 *
 * 信息来源：百度千帆官方文档 2026-07
 *   https://cloud.baidu.com/doc/WENXINWORKSHOP/index
 */
@Injectable()
export class ErnieProvider extends OpenAICompatibleProvider {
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
                vendor: 'Ernie',
                providerKey: 'ernie',
                apiKeyEnv: 'ERNIE_API_KEY',
                baseUrlEnv: 'ERNIE_BASE_URL',
                baseUrlDefault: 'https://qianfan.baidubce.com/v2',
                modelId: 'ernie-5.1',
                contextWindow: 128000,
                pricePer1kInput: 0.024,
                pricePer1kOutput: 0.048,
                rateLimit: { rpm: 60, tpm: 60000 },
                docUrl: 'https://cloud.baidu.com/doc/WENXINWORKSHOP/index',
                status: 'active',
                supportsStream: true,
            },
        );
    }
}
