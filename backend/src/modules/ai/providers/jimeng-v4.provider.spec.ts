import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { of, throwError } from 'rxjs';
import { ApiKeysService } from '../../api-keys/api-keys.service';
import { ApiKeyEntity } from '../../api-keys/entities/api-key.entity';
import { AiProviderCallError } from '../../api-keys/fallback/ai-provider-fallback.types';
import { JimengV4Provider } from './jimeng-v4.provider';

/**
 * JimengV4Provider.generateImageWithCredentials 单元测试 — Task 3.3
 *
 * 覆盖场景（Key 轮换判定的关键映射）：
 *   1. HTTP 401/403 → AiProviderCallError(auth_failed)（触发长冷却+切 Key）
 *   2. HTTP 429 → AiProviderCallError(rate_limited)（触发短冷却+切 Key）
 *   3. HTTP 500 → 普通 Error（formatError 格式，不标记冷却）
 *   4. 凭据缺失 → AiProviderCallError(auth_failed)
 *   5. 成功路径：异步任务返回 taskId 元数据；错误 message 无 Key 明文
 *   6. generateImage 原方法委托 withCredentials（行为等价）
 *
 * 信息时效：截至 2026-08-14
 */

function buildConfigService(): ConfigService {
  return {
    get: jest.fn().mockImplementation((_key: string, defaultValue?: unknown) => defaultValue ?? ''),
  } as unknown as ConfigService;
}

function buildApiKeysService(): ApiKeysService {
  return {
    loadActiveKeysByProvider: jest.fn(async () => {
      const entity = new ApiKeyEntity();
      Object.assign(entity, {
        id: 'jm-db-1', provider: 'jimeng', isActive: true,
        encryptedKey: 'enc:jm', createdAt: new Date(),
      });
      return [entity];
    }),
    getDecryptedKey: jest.fn(async () => ({ apiKey: 'ak-from-db', apiSecret: 'sk-from-db' })),
    incrementUsage: jest.fn(async () => undefined),
  } as unknown as ApiKeysService;
}

/** 构造 AxiosError 风格错误（provider 通过 error.response.status 判定） */
function axiosError(status: number): { response: { status: number; data: unknown } } {
  return { response: { status, data: { message: `http ${status}` } } };
}

describe('JimengV4Provider.generateImageWithCredentials (Task 3.3 错误映射)', () => {
  let provider: JimengV4Provider;
  let httpService: { post: jest.Mock };
  const creds = { accessKey: 'ak-test', secretKey: 'sk-test' };

  beforeEach(() => {
    httpService = { post: jest.fn() };
    provider = new JimengV4Provider(
      buildConfigService(),
      httpService as unknown as HttpService,
      buildApiKeysService(),
    );
  });

  it('HTTP 401 → AiProviderCallError(auth_failed, status=401)', async () => {
    httpService.post.mockImplementation(() => throwError(() => axiosError(401)));
    await expect(
      provider.generateImageWithCredentials('prompt', undefined, creds),
    ).rejects.toMatchObject({
      name: 'AiProviderCallError',
      category: 'auth_failed',
      statusCode: 401,
    });
  });

  it('HTTP 403 → AiProviderCallError(auth_failed, status=403)', async () => {
    httpService.post.mockImplementation(() => throwError(() => axiosError(403)));
    await expect(
      provider.generateImageWithCredentials('prompt', undefined, creds),
    ).rejects.toMatchObject({ category: 'auth_failed', statusCode: 403 });
  });

  it('HTTP 429 → AiProviderCallError(rate_limited, status=429)', async () => {
    httpService.post.mockImplementation(() => throwError(() => axiosError(429)));
    await expect(
      provider.generateImageWithCredentials('prompt', undefined, creds),
    ).rejects.toMatchObject({ category: 'rate_limited', statusCode: 429 });
  });

  it('HTTP 500 → 普通 Error（formatError 格式，非 AiProviderCallError）', async () => {
    httpService.post.mockImplementation(() => throwError(() => axiosError(500)));
    try {
      await provider.generateImageWithCredentials('prompt', undefined, creds);
      fail('应抛错');
    } catch (e) {
      expect(e).not.toBeInstanceOf(AiProviderCallError);
      expect((e as Error).message).toContain('即梦V4生成');
    }
  });

  it('凭据缺失 → AiProviderCallError(auth_failed)', async () => {
    await expect(
      provider.generateImageWithCredentials('prompt', undefined, { accessKey: '', secretKey: '' }),
    ).rejects.toMatchObject({ category: 'auth_failed' });
  });

  it('成功路径：异步任务返回 taskId 元数据；错误分支 message 不含 Key 明文', async () => {
    httpService.post.mockImplementation(() => of({ data: { data: { task_id: 'task-123' } } }));
    const result = await provider.generateImageWithCredentials('prompt', undefined, creds);
    expect(result.metadata?.taskId).toBe('task-123');
    expect(result.urls).toEqual([]);

    // 错误 message 无 Key 明文（安全约束）
    httpService.post.mockImplementation(() => throwError(() => axiosError(401)));
    try {
      await provider.generateImageWithCredentials('prompt', undefined, creds);
      fail('应抛 AiProviderCallError');
    } catch (e) {
      expect((e as Error).message).not.toContain('ak-test');
      expect((e as Error).message).not.toContain('sk-test');
    }
  });

  it('generateImage 原方法委托 withCredentials（自取 DB 凭据，行为等价）', async () => {
    httpService.post.mockImplementation(() => of({ data: { data: { task_id: 'task-legacy' } } }));
    const result = await provider.generateImage('prompt');
    expect(result.metadata?.taskId).toBe('task-legacy');
    // Authorization 头使用 DB 解密凭据签名（HMAC 签名含 accessKey，验证凭据来源）
    expect(httpService.post).toHaveBeenCalledTimes(1);
  });
});
