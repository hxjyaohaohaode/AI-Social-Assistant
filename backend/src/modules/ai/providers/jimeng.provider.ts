import { Injectable, Logger, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import * as crypto from 'crypto';
import { CircuitBreaker } from '../../../common/circuit-breaker/circuit-breaker.service';
import { ApiKeysService } from '../../api-keys/api-keys.service';

export interface JimengImageParams {
  prompt: string;
  imageUrls?: string[];
  width?: number;
  height?: number;
  scale?: number;
  seed?: number;
  model?: 'jimeng_t2i_v40' | 'jimeng_i2i_v30';
}

@Injectable()
export class JimengProvider {
  private readonly logger = new Logger(JimengProvider.name);
  private readonly circuitBreaker = new CircuitBreaker();
  private readonly accessKeyId: string;
  private readonly secretAccessKey: string;
  private readonly baseUrl = 'https://visual.volcengineapi.com';

  constructor(
    private readonly configService: ConfigService,
    private readonly httpService: HttpService,
    @Inject(forwardRef(() => ApiKeysService))
    private readonly apiKeysService: ApiKeysService,
  ) {
    this.accessKeyId = this.configService.get<string>('JIMENG_ACCESS_KEY', '');
    this.secretAccessKey = this.configService.get<string>('JIMENG_SECRET_KEY', '');
  }

  private async getCredentials(): Promise<{ accessKey: string; secretKey: string }> {
    try {
      const keys = await this.apiKeysService.loadActiveKeysByProvider('jimeng');
      if (keys.length > 0) {
        const key = keys[Math.floor(Math.random() * keys.length)];
        const decrypted = await this.apiKeysService.getDecryptedKey(key.id);
        await this.apiKeysService.incrementUsage(key.id);
        return {
          accessKey: decrypted.apiKey || '',
          secretKey: decrypted.apiSecret || '',
        };
      }
    } catch {
      this.logger.warn('从数据库加载Jimeng Key失败，回退到环境变量');
    }
    return {
      accessKey: this.accessKeyId,
      secretKey: this.secretAccessKey,
    };
  }

  private async signRequest(method: string, path: string, headers: Record<string, string>, body: string): Promise<Record<string, string>> {
    const creds = await this.getCredentials();
    if (!creds.accessKey || !creds.secretKey) {
      throw new Error('即梦AI Key未配置，请在系统设置>API密钥管理中添加火山引擎Access Key和Secret Key');
    }

    const timestamp = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    const date = timestamp.split('T')[0];

    const signedHeaders: Record<string, string> = {
      ...headers,
      'X-Date': timestamp,
      'Host': 'visual.volcengineapi.com',
    };

    const canonicalHeaders = Object.keys(signedHeaders)
      .sort()
      .map(k => `${k.toLowerCase()}:${signedHeaders[k]}`)
      .join('\n');
    const signedHeaderKeys = Object.keys(signedHeaders).sort().map(k => k.toLowerCase()).join(';');

    const hashBody = crypto.createHash('sha256').update(body).digest('hex');
    const canonicalRequest = [
      method,
      path,
      '',
      canonicalHeaders,
      '',
      signedHeaderKeys,
      hashBody,
    ].join('\n');

    const credentialScope = `${date}/cn-north-1/cv/request`;
    const hashCanonical = crypto.createHash('sha256').update(canonicalRequest).digest('hex');
    const stringToSign = ['HMAC-SHA256', timestamp, credentialScope, hashCanonical].join('\n');

    const kDate = crypto.createHmac('sha256', creds.secretKey).update(date).digest();
    const kRegion = crypto.createHmac('sha256', kDate).update('cn-north-1').digest();
    const kService = crypto.createHmac('sha256', kRegion).update('cv').digest();
    const kSigning = crypto.createHmac('sha256', kService).update('request').digest();
    const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

    const authorization = `HMAC-SHA256 Credential=${creds.accessKey}/${credentialScope}, SignedHeaders=${signedHeaderKeys}, Signature=${signature}`;

    return {
      ...signedHeaders,
      'Authorization': authorization,
    };
  }

  async generateImage(params: JimengImageParams): Promise<{ taskId: string; status: string; imageUrls?: string[] }> {
    if (this.circuitBreaker.isOpen()) {
      throw new Error('即梦服务暂时不可用，请稍后重试');
    }

    const isImageToImage = params.imageUrls && params.imageUrls.length > 0;
    const reqKey = params.model || (isImageToImage ? 'jimeng_t2i_v40' : 'jimeng_t2i_v40');

    const bodyObj: Record<string, unknown> = {
      req_key: reqKey,
      prompt: params.prompt,
    };

    if (params.imageUrls && params.imageUrls.length > 0) {
      bodyObj.image_urls = params.imageUrls;
    }
    if (params.width && params.height) {
      bodyObj.width = params.width;
      bodyObj.height = params.height;
    }
    if (params.scale !== undefined) {
      bodyObj.scale = params.scale;
    }
    if (params.seed !== undefined) {
      bodyObj.seed = params.seed;
    }

    const bodyStr = JSON.stringify(bodyObj);
    const path = '/?Action=CVSync2AsyncSubmitTask&Version=2022-08-31';

    try {
      const headers = await this.signRequest('POST', path, {
        'Content-Type': 'application/json',
      }, bodyStr);

      const response = await firstValueFrom(
        this.httpService.post(`${this.baseUrl}${path}`, bodyStr, {
          headers: { ...headers, 'Content-Type': 'application/json' },
          // P1：图片任务提交超时 30s
          timeout: 30000,
        }),
      );

      this.circuitBreaker.recordSuccess();

      const taskId = response.data?.data?.task_id || response.data?.task_id;
      if (!taskId) {
        const respData = response.data?.data;
        if (respData?.image_urls) {
          return {
            taskId: 'sync_completed',
            status: 'completed',
            imageUrls: respData.image_urls as string[],
          };
        }
        throw new Error(`即梦API未返回task_id: ${JSON.stringify(response.data)}`);
      }

      return { taskId, status: 'submitted' };
    } catch (error) {
      this.circuitBreaker.recordFailure();
      const msg = (error as { response?: { data?: unknown } })?.response?.data || (error instanceof Error ? error.message : String(error));
      this.logger.error(`即梦生成失败: ${JSON.stringify(msg)}`);
      throw new Error(`即梦图片生成失败: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`);
    }
  }

  async pollTask(taskId: string): Promise<{ status: string; output?: Record<string, unknown> }> {
    const bodyStr = JSON.stringify({ req_key: 'high_aes', task_id: taskId });
    const path = '/?Action=CVSync2AsyncGetResult&Version=2022-08-31';

    try {
      const headers = await this.signRequest('POST', path, {
        'Content-Type': 'application/json',
      }, bodyStr);

      const response = await firstValueFrom(
        this.httpService.post(`${this.baseUrl}${path}`, bodyStr, {
          headers: { ...headers, 'Content-Type': 'application/json' },
          // P1：任务状态轮询超时 15s
          timeout: 15000,
        }),
      );

      const status = response.data?.data?.status;
      const output = response.data?.data;

      if (status === 'done' || response.data?.code === 10000) {
        return { status: 'completed', output };
      }
      if (status === 'failed') {
        return { status: 'failed', output };
      }
      return { status: 'processing', output };
    } catch (error) {
      this.logger.error(`即梦轮询失败: ${(error as Error).message}`);
      throw error;
    }
  }

  isAvailable(): boolean {
    return !this.circuitBreaker.isOpen();
  }
}
