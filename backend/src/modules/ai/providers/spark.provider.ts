import { Injectable, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { OpenAICompatibleProvider } from './openai-compatible.provider';
import { ApiKeysService } from '../../api-keys/api-keys.service';

/**
 * 讯飞星火 Spark Provider
 *
 * 接入 spark-ultra 模型。
 * 替代已下线的 Spark Max（2026-03-10 下线）。
 *
 * 信息来源：讯飞开放平台官方文档 2026-07
 *   https://www.xfyun.cn/doc/spark/
 */
@Injectable()
export class SparkProvider extends OpenAICompatibleProvider {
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
                vendor: 'Spark',
                providerKey: 'spark',
                apiKeyEnv: 'SPARK_API_KEY',
                baseUrlEnv: 'SPARK_BASE_URL',
                baseUrlDefault: 'https://spark-api-open.xf-yun.com/v1',
                modelId: 'spark-ultra',
                contextWindow: 128000,
                pricePer1kInput: 0.018,
                pricePer1kOutput: 0.018,
                rateLimit: { rpm: 30, tpm: 30000 },
                docUrl: 'https://www.xfyun.cn/doc/spark/',
                status: 'active',
                supportsStream: true,
            },
        );
    }
}
