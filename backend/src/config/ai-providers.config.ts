import { ConfigService } from '@nestjs/config';

export interface AIProviderConfig {
  deepseek: {
    apiKey: string;
    baseUrl: string;
    model: string;
  };
  kling: {
    accessKey: string;
    secretKey: string;
    baseUrl: string;
  };
  tongyi: {
    apiKey: string;
    baseUrl: string;
  };
  coze: {
    accessToken: string;
    baseUrl: string;
  };
}

export const getAIProviderConfig = (configService: ConfigService): AIProviderConfig => ({
  deepseek: {
    apiKey: configService.get<string>('DEEPSEEK_API_KEY', ''),
    baseUrl: configService.get<string>('DEEPSEEK_BASE_URL', 'https://api.deepseek.com/v1'),
    // 已下线模型清理：deepseek-chat → deepseek-v4-pro
    model: configService.get<string>('DEEPSEEK_MODEL', 'deepseek-v4-pro'),
  },
  kling: {
    accessKey: configService.get<string>('KLING_ACCESS_KEY', ''),
    secretKey: configService.get<string>('KLING_SECRET_KEY', ''),
    baseUrl: configService.get<string>('KLING_BASE_URL', 'https://api.klingai.com/v1'),
  },
  tongyi: {
    apiKey: configService.get<string>('TONGYI_API_KEY', ''),
    baseUrl: configService.get<string>('TONGYI_BASE_URL', 'https://dashscope.aliyuncs.com/api/v1'),
  },
  coze: {
    accessToken: configService.get<string>('COZE_ACCESS_TOKEN', ''),
    baseUrl: configService.get<string>('COZE_BASE_URL', 'https://api.coze.cn/v1'),
  },
});
