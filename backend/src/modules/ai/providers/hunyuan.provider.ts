import { Injectable, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { OpenAICompatibleProvider } from './openai-compatible.provider';
import { ApiKeysService } from '../../api-keys/api-keys.service';

/**
 * 腾讯混元 Hunyuan Provider
 *
 * 接入 hunyuan-pro / hunyuan-standard / hy3 模型。
 * 通过腾讯混元 OpenAI 兼容接口提供。
 *
 * 信息来源：腾讯混元大模型官方文档 2026-07
 *   https://cloud.tencent.com/document/product/1729
 */
@Injectable()
export class HunyuanProvider extends OpenAICompatibleProvider {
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
        vendor: 'Hunyuan',
        providerKey: 'hunyuan',
        apiKeyEnv: 'HUNYUAN_API_KEY',
        baseUrlEnv: 'HUNYUAN_BASE_URL',
        baseUrlDefault: 'https://api.hunyuan.cloud.tencent.com/v1',
        modelId: 'hunyuan-pro',
        contextWindow: 256000,
        pricePer1kInput: 0.015,
        pricePer1kOutput: 0.05,
        rateLimit: { rpm: 60, tpm: 60000 },
        docUrl: 'https://cloud.tencent.com/document/product/1729',
        status: 'active',
        supportsStream: true,
      },
    );
  }
}
