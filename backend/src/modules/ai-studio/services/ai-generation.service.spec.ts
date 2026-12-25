import { InternalServerErrorException } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { DeepSeekProvider } from '../../ai/providers/deepseek.provider';
import { JimengV4Provider } from '../../ai/providers/jimeng-v4.provider';
import { KlingV3Provider } from '../../ai/providers/kling-v3.provider';
import { TongyiWanxiangV2Provider } from '../../ai/providers/tongyi-wanxiang-v2.provider';
import { AiHistoryService } from './ai-history.service';
import { AiGenerationService } from './ai-generation.service';
import { GenerateImageDto } from '../dto/ai-generation.dto';
import { AiProviderFallbackService } from '../../api-keys/fallback/ai-provider-fallback.service';
import { AiKeyContext } from '../../api-keys/fallback/ai-provider-fallback.types';
import {
  FallbackChainError,
  FallbackOutcome,
} from '../../../common/fallback/fallback-matrix.service';
import { FallbackLayer } from '../../../common/fallback/fallback-strategy.types';

/**
 * AiGenerationService.generateImage 兜底矩阵接入测试 — Task 3.3
 *
 * 覆盖场景：
 *   1. 注入 fallback → 走 execute（capability=image、requestId 透传、jimeng/tongyi 执行器）
 *   2. jimeng 执行器以注入凭据调用 generateImageWithCredentials（多 Key 轮换接入点）
 *   3. 全链失败 → historyService.fail 落库 + InternalServerErrorException（不静默换模型）
 *   4. 未注入 fallback → 原直连路径（jimengV4Provider.generateImage）
 *
 * 信息时效：截至 2026-08-14
 */

/** mock provider 集（jest.Mock 类型，构造服务时再断言为 Provider 类型） */
function buildProviders() {
  return {
    deepSeek: {} as DeepSeekProvider,
    jimeng: {
      generateImage: jest.fn(),
      generateImageWithCredentials: jest.fn(),
    },
    kling: {} as KlingV3Provider,
    tongyi: {
      generateImage: jest.fn(),
      generateImageWithCredentials: jest.fn(),
    },
  };
}

/** 以 mock providers 构造 AiGenerationService */
function buildService(
  providers: ReturnType<typeof buildProviders>,
  history: AiHistoryService,
  fallback?: AiProviderFallbackService,
): AiGenerationService {
  return new AiGenerationService(
    providers.deepSeek,
    providers.jimeng as unknown as JimengV4Provider,
    providers.kling,
    providers.tongyi as unknown as TongyiWanxiangV2Provider,
    history,
    { add: jest.fn() } as unknown as Queue,
    fallback,
  );
}

function buildHistoryService() {
  return {
    create: jest.fn(async () => ({ id: 'hist-1' })),
    complete: jest.fn(async () => undefined),
    fail: jest.fn(async () => undefined),
    markProcessing: jest.fn(async () => undefined),
  } as unknown as AiHistoryService;
}

function buildFallbackMock(
  outcome: FallbackOutcome<{ urls: string[] }>,
): AiProviderFallbackService {
  return {
    execute: jest.fn(async () => outcome),
  } as unknown as AiProviderFallbackService;
}

describe('AiGenerationService.generateImage (Task 3.3 兜底矩阵接入)', () => {
  const dto: GenerateImageDto = { prompt: '一只戴墨镜的猫', requestId: 'req-img-1' };

  it('注入 fallback → 走 execute（capability=image、requestId/executors 透传）', async () => {
    const providers = buildProviders();
    providers.jimeng.generateImageWithCredentials.mockResolvedValue({
      urls: ['https://cdn.example.com/a.png'],
    });
    const fallback = buildFallbackMock({
      success: true,
      channel: 'primary_key',
      value: { urls: ['https://cdn.example.com/a.png'] },
      degraded: false,
      traces: [],
      totalDurationMs: 10,
    });
    const service = buildService(providers, buildHistoryService(), fallback);

    const result = await service.generateImage(dto, 'user-1');
    expect(result.status).toBe('completed');
    expect(result.urls).toEqual(['https://cdn.example.com/a.png']);
    expect(fallback.execute).toHaveBeenCalledTimes(1);

    const arg = (fallback.execute as jest.Mock).mock.calls[0][0];
    expect(arg.capability).toBe('image');
    expect(arg.userId).toBe('user-1');
    expect(arg.requestId).toBe('req-img-1');
    expect(Object.keys(arg.executors).sort()).toEqual(['jimeng', 'tongyi']);
  });

  it('jimeng 执行器以注入凭据调用 generateImageWithCredentials（Key 轮换接入点）', async () => {
    const providers = buildProviders();
    providers.jimeng.generateImageWithCredentials.mockResolvedValue({ urls: ['u1'] });
    const fallback = buildFallbackMock({
      success: true, channel: 'primary_key', value: { urls: ['u1'] },
      degraded: false, traces: [], totalDurationMs: 1,
    });
    const service = buildService(providers, buildHistoryService(), fallback);
    await service.generateImage(dto, 'user-1');

    // 从 execute 收到的 executors 中手动触发 jimeng 执行器，验证凭据注入链
    const arg = (fallback.execute as jest.Mock).mock.calls[0][0];
    const ctx: AiKeyContext = { keyId: 'jm-9', apiKey: 'ak-9', apiSecret: 'sk-9' };
    await arg.executors.jimeng(ctx);
    expect(providers.jimeng.generateImageWithCredentials).toHaveBeenCalledWith(
      dto.prompt,
      expect.objectContaining({}),
      { accessKey: 'ak-9', secretKey: 'sk-9' },
    );
  });

  it('全链失败 → historyService.fail 落库 + InternalServerErrorException', async () => {
    const providers = buildProviders();
    const history = buildHistoryService();
    const chainError = new FallbackChainError(FallbackLayer.AI_PROVIDER, [
      { channel: 'explicit_failure', success: false, attempts: 1, durationMs: 0,
        error: 'AI 供应商兜底链全部失败：无具备该能力(image)的可用供应商（尝试链 jimeng→tongyi）' },
    ]);
    const fallback = buildFallbackMock({
      success: false,
      channel: null,
      error: chainError,
      degraded: true,
      traces: [],
      totalDurationMs: 5,
    });
    const service = buildService(providers, history, fallback);

    await expect(service.generateImage(dto, 'user-1')).rejects.toThrow(
      InternalServerErrorException,
    );
    expect(history.fail).toHaveBeenCalledWith(
      'hist-1',
      expect.stringContaining('无具备该能力(image)的可用供应商'),
    );
  });

  it('未注入 fallback → 原直连路径（jimengV4Provider.generateImage）', async () => {
    const providers = buildProviders();
    providers.jimeng.generateImage.mockResolvedValue({
      urls: ['https://cdn.example.com/legacy.png'],
    });
    const service = buildService(providers, buildHistoryService());

    const result = await service.generateImage(dto, 'user-1');
    expect(result.status).toBe('completed');
    expect(providers.jimeng.generateImage).toHaveBeenCalledTimes(1);
    expect(providers.jimeng.generateImageWithCredentials).not.toHaveBeenCalled();
  });
});
