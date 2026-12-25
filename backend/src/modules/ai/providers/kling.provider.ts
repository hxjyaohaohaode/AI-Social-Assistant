import { Injectable, Logger, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import * as crypto from 'crypto';
import { CircuitBreaker } from '../../../common/circuit-breaker/circuit-breaker.service';
import { ApiKeysService } from '../../api-keys/api-keys.service';

export interface KlingTaskResult {
  taskId: string;
  status: 'submitted' | 'processing' | 'completed' | 'failed';
  output?: Record<string, unknown>;
}

export interface KlingCredentials {
  accessKey: string;
  secretKey: string;
  keyId?: string;
}

export interface KlingVideoParams {
  prompt?: string;
  negativePrompt?: string;
  duration?: number;
  mode?: 'std' | 'pro';
  aspectRatio?: string;
  sound?: boolean;
  cfgScale?: number;
  seed?: number;
  imageUrl?: string;
  imageTailUrl?: string;
  videoUrl?: string;
  videoReferType?: 'feature' | 'base';
}

export interface KlingImageParams {
  prompt: string;
  negativePrompt?: string;
  aspectRatio?: string;
  style?: string;
  seed?: number;
  imageUrl?: string;
  imageFidelity?: number;
}

@Injectable()
export class KlingProvider {
  private readonly logger = new Logger(KlingProvider.name);
  private readonly baseUrl: string;
  private readonly circuitBreaker = new CircuitBreaker();

  constructor(
    private readonly configService: ConfigService,
    private readonly httpService: HttpService,
    @Inject(forwardRef(() => ApiKeysService))
    private readonly apiKeysService: ApiKeysService,
  ) {
    this.baseUrl = this.configService.get<string>('KLING_BASE_URL', 'https://api.klingai.com/v1');
  }

  private async getCredentials(): Promise<KlingCredentials> {
    try {
      const keys = await this.apiKeysService.loadActiveKeysByProvider('kling');
      if (keys.length > 0) {
        const key = keys[Math.floor(Math.random() * keys.length)];
        const decrypted = await this.apiKeysService.getDecryptedKey(key.id);
        await this.apiKeysService.incrementUsage(key.id);
        return {
          accessKey: decrypted.apiKey || '',
          secretKey: decrypted.apiSecret || '',
          keyId: key.id,
        };
      }
    } catch {
      this.logger.warn('从数据库加载Kling Key失败，回退到环境变量');
    }
    return {
      accessKey: this.configService.get<string>('KLING_ACCESS_KEY', ''),
      secretKey: this.configService.get<string>('KLING_SECRET_KEY', ''),
    };
  }

  private generateJwtToken(accessKey: string, secretKey: string): string {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const payload = Buffer.from(JSON.stringify({
      iss: accessKey,
      exp: now + 1800,
      nbf: now - 5,
    })).toString('base64url');
    const signature = crypto
      .createHmac('sha256', secretKey)
      .update(`${header}.${payload}`)
      .digest('base64url');
    return `${header}.${payload}.${signature}`;
  }

  private async makeAuthHeaders(): Promise<Record<string, string>> {
    const creds = await this.getCredentials();
    if (!creds.accessKey || !creds.secretKey) {
      throw new Error('可灵AI Key未配置，请在系统设置>API密钥管理中添加Kling Access Key和Secret Key');
    }
    const token = this.generateJwtToken(creds.accessKey, creds.secretKey);
    return {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
  }

  async submitVideoTask(params: KlingVideoParams): Promise<KlingTaskResult> {
    if (this.circuitBreaker.isOpen()) {
      throw new Error('Kling服务暂时不可用，请稍后重试');
    }

    const headers = await this.makeAuthHeaders();

    let endpoint: string;
    const body: Record<string, unknown> = {};

    if (params.videoUrl) {
      endpoint = '/videos/video2video';
      body.model_name = 'kling-v3-omni';
      body.video_list = [{
        video_url: params.videoUrl,
        refer_type: params.videoReferType || 'feature',
      }];
      if (params.prompt) body.prompt = params.prompt;
      if (params.duration) body.duration = params.duration;
      if (params.mode) body.mode = params.mode;
      if (params.cfgScale !== undefined) body.cfg_scale = params.cfgScale;
      if (params.seed !== undefined) body.seed = params.seed;
    } else if (params.imageUrl && params.imageTailUrl) {
      endpoint = '/videos/image2video';
      body.model_name = 'kling-v3-omni';
      body.image_list = [
        { image_url: params.imageUrl, image_type: 'first_frame' },
        { image_url: params.imageTailUrl, image_type: 'last_frame' },
      ];
      if (params.prompt) body.prompt = params.prompt;
      if (params.negativePrompt) body.negative_prompt = params.negativePrompt;
      if (params.duration) body.duration = params.duration;
      if (params.mode) body.mode = params.mode;
      if (params.cfgScale !== undefined) body.cfg_scale = params.cfgScale;
      if (params.seed !== undefined) body.seed = params.seed;
    } else if (params.imageUrl) {
      endpoint = '/videos/image2video';
      body.model_name = 'kling-v3-omni';
      body.image_list = [{ image_url: params.imageUrl, image_type: 'first_frame' }];
      if (params.prompt) body.prompt = params.prompt;
      if (params.negativePrompt) body.negative_prompt = params.negativePrompt;
      if (params.duration) body.duration = params.duration;
      if (params.mode) body.mode = params.mode;
      if (params.cfgScale !== undefined) body.cfg_scale = params.cfgScale;
      if (params.seed !== undefined) body.seed = params.seed;
    } else {
      endpoint = '/videos/text2video';
      body.model_name = 'kling-v3-omni';
      body.prompt = params.prompt || '';
      if (params.negativePrompt) body.negative_prompt = params.negativePrompt;
      if (params.duration) body.duration = params.duration;
      if (params.mode) body.mode = params.mode;
      if (params.cfgScale !== undefined) body.cfg_scale = params.cfgScale;
      if (params.seed !== undefined) body.seed = params.seed;
    }

    if (params.sound) body.sound = 'on';
    const ratioMap: Record<string, string> = {
      '16:9': '16:9', '9:16': '9:16', '1:1': '1:1', '3:4': '3:4', '4:3': '4:3',
    };
    if (params.aspectRatio && ratioMap[params.aspectRatio]) {
      body.aspect_ratio = ratioMap[params.aspectRatio];
    }

    try {
      const response = await firstValueFrom(
        // P1：视频/图片任务提交超时 30s
        this.httpService.post(`${this.baseUrl}${endpoint}`, body, { headers, timeout: 30000 }),
      );
      this.circuitBreaker.recordSuccess();
      const taskId = response.data?.data?.task_id || response.data?.task_id;
      if (!taskId) {
        throw new Error(`Kling API未返回task_id: ${JSON.stringify(response.data)}`);
      }
      return { taskId, status: 'submitted' };
    } catch (error) {
      this.circuitBreaker.recordFailure();
      const msg = (error as { response?: { data?: unknown } })?.response?.data || (error instanceof Error ? error.message : String(error));
      this.logger.error(`Kling提交视频任务失败: ${JSON.stringify(msg)}`);
      throw new Error(`可灵视频生成失败: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`);
    }
  }

  async submitImageTask(params: KlingImageParams): Promise<KlingTaskResult> {
    if (this.circuitBreaker.isOpen()) {
      throw new Error('Kling服务暂时不可用，请稍后重试');
    }

    const headers = await this.makeAuthHeaders();
    const body: Record<string, unknown> = {
      model_name: 'kling-v3-omni',
      prompt: params.prompt,
    };

    if (params.negativePrompt) body.negative_prompt = params.negativePrompt;
    if (params.aspectRatio) body.aspect_ratio = params.aspectRatio;
    if (params.style) body.style = params.style;
    if (params.seed !== undefined) body.seed = params.seed;

    if (params.imageUrl) {
      body.image_list = [{ image_url: params.imageUrl, image_type: 'reference' }];
      if (params.imageFidelity !== undefined) body.image_fidelity = params.imageFidelity;
    }

    try {
      const response = await firstValueFrom(
        // P1：图片任务提交超时 30s
        this.httpService.post(`${this.baseUrl}/images/generations`, body, { headers, timeout: 30000 }),
      );
      this.circuitBreaker.recordSuccess();
      const taskId = response.data?.data?.task_id || response.data?.task_id;
      if (!taskId) {
        throw new Error(`Kling API未返回task_id: ${JSON.stringify(response.data)}`);
      }
      return { taskId, status: 'submitted' };
    } catch (error) {
      this.circuitBreaker.recordFailure();
      const msg = (error as { response?: { data?: unknown } })?.response?.data || (error instanceof Error ? error.message : String(error));
      this.logger.error(`Kling提交图片任务失败: ${JSON.stringify(msg)}`);
      throw new Error(`可灵图片生成失败: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`);
    }
  }

  async pollTask(taskId: string, taskType: 'video' | 'image'): Promise<KlingTaskResult> {
    const headers = await this.makeAuthHeaders();
    const endpoint = taskType === 'video'
      ? `/videos/generations/${taskId}`
      : `/images/generations/${taskId}`;

    try {
      const response = await firstValueFrom(
        // P1：轮询查询超时 15s
        this.httpService.get(`${this.baseUrl}${endpoint}`, { headers, timeout: 15000 }),
      );

      const taskStatus = response.data?.data?.task_status || response.data?.task_status;
      const output = response.data?.data?.task_result || response.data?.task_result;

      return {
        taskId,
        status: this.mapStatus(taskStatus),
        output,
      };
    } catch (error) {
      this.logger.error(`Kling轮询任务失败: ${(error as Error).message}`);
      throw error;
    }
  }

  isAvailable(): boolean {
    return !this.circuitBreaker.isOpen();
  }

  private mapStatus(status: string): 'submitted' | 'processing' | 'completed' | 'failed' {
    const statusMap: Record<string, 'submitted' | 'processing' | 'completed' | 'failed'> = {
      submitted: 'submitted',
      processing: 'processing',
      processing_progress: 'processing',
      completed: 'completed',
      success: 'completed',
      succeed: 'completed',
      failed: 'failed',
    };
    return statusMap[status] || 'submitted';
  }
}
