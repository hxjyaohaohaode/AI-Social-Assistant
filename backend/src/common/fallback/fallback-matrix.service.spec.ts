import { InternalServerErrorException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { FallbackEventEntity } from './fallback-event.entity';
import {
  FallbackMatrixService,
  FallbackChainError,
} from './fallback-matrix.service';
import {
  FallbackLayer,
  FallbackLayerStrategy,
  FallbackPolicyParams,
} from './fallback-strategy.types';

/**
 * FallbackMatrixService 单元测试（deep-harden-fallback-matrix Task 3.1.5）
 *
 * 覆盖场景：
 *   1. 策略评估：阈值触发降级（CLOSED 偶发降级事件 / 达阈值转 OPEN + 周期内不重复写事件）
 *   2. 冷却期跳过主链路（主链路执行器 0 次调用 + skipped trace）
 *   3. 半开探测恢复（recovered 事件 + 状态回 CLOSED）与探测失败限频
 *   4. 全链失败返回明确错误（FallbackChainError + failed 事件）
 *   5. 事件写入（mock repository：字段透传 / 落库失败不阻断业务）
 *   6. 契约防御：未注册层拒绝执行 / 空 fallbacks 拒绝注册 / 超出策略声明的兜底忽略
 *
 * 信息时效：截至 2026-08-14
 */

/** 测试时间基线（任意固定时刻，用 setNow 推进模拟冷却/限频） */
const BASE_MS = 1_780_000_000_000;

/** 构造 PUBLISH_CHANNEL 层测试策略（通道名对齐 fallback-strategy.types.ts 约定） */
function makeStrategy(
  policy: Partial<FallbackPolicyParams> = {},
): FallbackLayerStrategy {
  return {
    layer: FallbackLayer.PUBLISH_CHANNEL,
    primary: {
      channel: 'oauth_api',
      executor: 'OAuthPublishService',
      degradeCondition: '主链路 OAuth 发布失败',
    },
    fallbacks: [
      {
        channel: 'cookie_bridge',
        executor: 'CookieBridgeService',
        degradeCondition: 'OAuth 重试耗尽',
      },
      {
        channel: 'python_spawn',
        executor: 'SpawnDirectService',
        degradeCondition: 'Cookie 通道失效',
      },
    ],
    policy: {
      failureThreshold: 2,
      cooldownSeconds: 60,
      maxRetries: 0,
      halfOpenProbeSeconds: 30,
      ...policy,
    },
  };
}

/** mock repository：create 原样返回、save 默认成功 */
function makeRepo(): {
  repo: { create: jest.Mock; save: jest.Mock };
  savedEvents: unknown[];
} {
  const savedEvents: unknown[] = [];
  const repo = {
    create: jest.fn((entity: unknown) => entity),
    save: jest.fn(async (entity: unknown) => {
      savedEvents.push(entity);
      return entity;
    }),
  };
  return { repo, savedEvents };
}

describe('FallbackMatrixService (Task 3.1)', () => {
  let service: FallbackMatrixService;
  let repo: { create: jest.Mock; save: jest.Mock };
  let savedEvents: unknown[];
  let dateNowSpy: jest.SpyInstance;

  /** 推进虚拟时钟（相对 BASE_MS 的秒数） */
  const setNow = (seconds: number): void => {
    dateNowSpy.mockReturnValue(BASE_MS + seconds * 1000);
  };

  beforeEach(() => {
    ({ repo, savedEvents } = makeRepo());
    service = new FallbackMatrixService(
      repo as unknown as Repository<FallbackEventEntity>,
    );
    dateNowSpy = jest.spyOn(Date, 'now');
    setNow(0);
  });

  afterEach(() => {
    dateNowSpy.mockRestore();
    jest.restoreAllMocks();
  });

  const savedStatuses = (): string[] =>
    savedEvents.map((e) => (e as { status: string }).status);

  // -------------------- 1. 策略评估：阈值触发降级 --------------------

  it('主链路成功 → success=true、channel=主通道、degraded=false、value 透传、无事件', async () => {
    service.registerLayer(makeStrategy());
    const outcome = await service.executeWithFallback(
      FallbackLayer.PUBLISH_CHANNEL,
      async () => 'ok-primary',
      [async () => 'ok-fb1'],
    );

    expect(outcome.success).toBe(true);
    expect(outcome.channel).toBe('oauth_api');
    expect(outcome.degraded).toBe(false);
    expect(outcome.value).toBe('ok-primary');
    expect(savedEvents).toHaveLength(0);
  });

  it('CLOSED 态单次主链路失败未达阈值 → 兜底承接 + triggered 事件记录降级', async () => {
    service.registerLayer(makeStrategy({ failureThreshold: 3 }));
    const primary = jest.fn(async () => {
      throw new Error('oauth timeout');
    });
    const outcome = await service.executeWithFallback(
      FallbackLayer.PUBLISH_CHANNEL,
      primary,
      [async () => 'ok-fb1'],
    );

    expect(outcome.success).toBe(true);
    expect(outcome.channel).toBe('cookie_bridge');
    expect(outcome.degraded).toBe(true);
    expect(outcome.value).toBe('ok-fb1');
    expect(savedStatuses()).toEqual(['triggered']);
    const event = savedEvents[0] as { layer: string; channel: string; fallbackChannel: string; reason: string };
    expect(event.layer).toBe('PUBLISH_CHANNEL');
    expect(event.channel).toBe('oauth_api');
    expect(event.fallbackChannel).toBe('cookie_bridge');
    expect(event.reason).toContain('oauth timeout');
  });

  it('连续失败达阈值 → 层转 OPEN + 写周期 triggered 事件；同周期后续兜底不重复写', async () => {
    service.registerLayer(makeStrategy({ failureThreshold: 2 }));
    const primary = jest.fn(async () => {
      throw new Error('down');
    });

    // 第 1 次：count=1 < 2，CLOSED 偶发降级（triggered）
    await service.executeWithFallback(FallbackLayer.PUBLISH_CHANNEL, primary, [async () => 'ok-fb1']);
    // 第 2 次：count=2 达阈值 → OPEN + 周期 triggered
    await service.executeWithFallback(FallbackLayer.PUBLISH_CHANNEL, primary, [async () => 'ok-fb1']);

    const snapshot = service.getLayerSnapshot(FallbackLayer.PUBLISH_CHANNEL);
    expect(snapshot?.state).toBe('OPEN');
    expect(savedStatuses()).toEqual(['triggered', 'triggered']);

    // 第 3 次：冷却期内直接走兜底，无新周期事件
    setNow(10);
    const third = await service.executeWithFallback(
      FallbackLayer.PUBLISH_CHANNEL,
      primary,
      [async () => 'ok-fb1'],
    );
    expect(primary).toHaveBeenCalledTimes(2); // 第 3 次未触碰主链路
    expect(third.traces[0].skipped).toBe(true);
    expect(savedStatuses()).toEqual(['triggered', 'triggered']);
  });

  // -------------------- 2. 冷却期跳过主链路 --------------------

  it('冷却期内主链路执行器不被调用，直接依序走兜底链', async () => {
    service.registerLayer(
      makeStrategy({ failureThreshold: 1, cooldownSeconds: 60 }),
    );
    const primary = jest.fn(async () => {
      throw new Error('primary dead');
    });

    // 触发熔断（阈值 1）
    await service.executeWithFallback(FallbackLayer.PUBLISH_CHANNEL, primary, [
      async () => {
        throw new Error('fb1 dead');
      },
      async () => 'ok-fb2',
    ]);
    expect(service.getLayerSnapshot(FallbackLayer.PUBLISH_CHANNEL)?.state).toBe('OPEN');

    // 冷却期内（30s < 60s）：主链路 0 调用，兜底链依序到第 2 步
    setNow(30);
    const outcome = await service.executeWithFallback(
      FallbackLayer.PUBLISH_CHANNEL,
      primary,
      [
        async () => {
          throw new Error('fb1 dead');
        },
        async () => 'ok-fb2',
      ],
    );
    expect(primary).toHaveBeenCalledTimes(1); // 仅熔断前那一次
    expect(outcome.success).toBe(true);
    expect(outcome.channel).toBe('python_spawn');
    expect(outcome.traces[0].skipped).toBe(true);
    expect(outcome.traces.map((t) => t.channel)).toEqual([
      'oauth_api',
      'cookie_bridge',
      'python_spawn',
    ]);
  });

  // -------------------- 3. 半开探测恢复 --------------------

  it('冷却期满半开探测成功 → recovered 事件 + 状态回 CLOSED + 后续请求回主链路', async () => {
    service.registerLayer(
      makeStrategy({ failureThreshold: 1, cooldownSeconds: 60 }),
    );
    const failing = jest.fn(async (): Promise<string> => {
      throw new Error('primary down');
    });
    const healthy = jest.fn(async (): Promise<string> => 'recovered-primary');
    const fallback = [async () => 'ok-fb1'];

    // 触发熔断
    await service.executeWithFallback(FallbackLayer.PUBLISH_CHANNEL, failing, fallback);
    // 冷却期满：半开探测，主链路已恢复
    setNow(61);
    const probeOutcome = await service.executeWithFallback(
      FallbackLayer.PUBLISH_CHANNEL,
      healthy,
      fallback,
    );

    expect(probeOutcome.success).toBe(true);
    expect(probeOutcome.channel).toBe('oauth_api');
    expect(probeOutcome.value).toBe('recovered-primary');
    expect(probeOutcome.degraded).toBe(false);
    expect(savedStatuses()).toEqual(['triggered', 'recovered']);
    const recovered = savedEvents[1] as { recoveredAt: Date | null };
    expect(recovered.recoveredAt).toBeInstanceOf(Date);

    // 恢复后：状态 CLOSED，下一次仍走主链路
    expect(service.getLayerSnapshot(FallbackLayer.PUBLISH_CHANNEL)?.state).toBe('CLOSED');
    const after = await service.executeWithFallback(
      FallbackLayer.PUBLISH_CHANNEL,
      healthy,
      fallback,
    );
    expect(after.channel).toBe('oauth_api');
  });

  it('半开探测失败 → 回 OPEN 同一周期（无新 triggered），限频窗口内不再探测', async () => {
    service.registerLayer(
      makeStrategy({ failureThreshold: 1, cooldownSeconds: 60, halfOpenProbeSeconds: 30 }),
    );
    const primary = jest.fn(async (): Promise<string> => {
      throw new Error('still down');
    });
    const fallback = [async () => 'ok-fb1'];

    await service.executeWithFallback(FallbackLayer.PUBLISH_CHANNEL, primary, fallback);
    expect(service.getLayerSnapshot(FallbackLayer.PUBLISH_CHANNEL)?.state).toBe('OPEN');

    // 冷却期满：探测失败（第 2 次主链路调用）
    setNow(61);
    await service.executeWithFallback(FallbackLayer.PUBLISH_CHANNEL, primary, fallback);
    expect(primary).toHaveBeenCalledTimes(2);
    expect(savedStatuses()).toEqual(['triggered']); // 同周期不重复写

    // 限频窗口内（+10s < halfOpenProbe 30s）：不再探测主链路
    setNow(71);
    await service.executeWithFallback(FallbackLayer.PUBLISH_CHANNEL, primary, fallback);
    expect(primary).toHaveBeenCalledTimes(2);

    // 限频窗口外（+31s > 30s）：再次探测（第 3 次主链路调用）
    setNow(92);
    await service.executeWithFallback(FallbackLayer.PUBLISH_CHANNEL, primary, fallback);
    expect(primary).toHaveBeenCalledTimes(3);
  });

  // -------------------- 4. 全链失败返回明确错误 --------------------

  it('全链失败 → success=false + FallbackChainError 含各通道明细 + failed 事件', async () => {
    service.registerLayer(makeStrategy({ failureThreshold: 2 }));
    const outcome = await service.executeWithFallback(
      FallbackLayer.PUBLISH_CHANNEL,
      async () => {
        throw new Error('primary dead');
      },
      [
        async () => {
          throw new Error('fb1 dead');
        },
        async () => {
          throw new Error('fb2 dead');
        },
      ],
    );

    expect(outcome.success).toBe(false);
    expect(outcome.channel).toBeNull();
    expect(outcome.error).toBeInstanceOf(FallbackChainError);
    expect(outcome.error?.layer).toBe(FallbackLayer.PUBLISH_CHANNEL);
    expect(outcome.error?.message).toContain('oauth_api');
    expect(outcome.error?.message).toContain('fb2 dead');
    expect(outcome.traces.map((t) => t.success)).toEqual([false, false, false]);
    // 未达阈值且无兜底承接成功 → 无 triggered，仅 failed（明确失败态）
    expect(savedStatuses()).toEqual(['failed']);
  });

  it('通道内重试：maxRetries=2 时单通道执行器共调用 3 次', async () => {
    service.registerLayer(
      makeStrategy({ failureThreshold: 3, maxRetries: 2 }),
    );
    const primary = jest.fn(async () => {
      throw new Error('retry-me');
    });
    const outcome = await service.executeWithFallback(
      FallbackLayer.PUBLISH_CHANNEL,
      primary,
      [async () => 'ok-fb1'],
    );

    expect(primary).toHaveBeenCalledTimes(3); // maxRetries(2) + 首次
    expect(outcome.traces[0].attempts).toBe(3);
    expect(outcome.success).toBe(true);
  });

  // -------------------- 5. 事件写入与健壮性 --------------------

  it('resourceId/traceId 透传到 fallback_events 事件', async () => {
    service.registerLayer(makeStrategy());
    await service.executeWithFallback(
      FallbackLayer.PUBLISH_CHANNEL,
      async () => {
        throw new Error('boom');
      },
      [async () => 'ok-fb1'],
      { resourceId: 'publish-task-42', traceId: 'trace-abc' },
    );

    const event = savedEvents[0] as { resourceId: string | null; traceId: string | null };
    expect(event.resourceId).toBe('publish-task-42');
    expect(event.traceId).toBe('trace-abc');
  });

  it('事件落库失败 → 不阻断业务，outcome 正常返回', async () => {
    const failingRepo = {
      create: jest.fn((entity: unknown) => entity),
      save: jest.fn(async () => {
        throw new Error('db down');
      }),
    };
    const svc = new FallbackMatrixService(
      failingRepo as unknown as Repository<FallbackEventEntity>,
    );
    svc.registerLayer(makeStrategy());

    const outcome = await svc.executeWithFallback(
      FallbackLayer.PUBLISH_CHANNEL,
      async () => {
        throw new Error('primary dead');
      },
      [async () => 'ok-fb1'],
    );

    expect(outcome.success).toBe(true);
    expect(outcome.channel).toBe('cookie_bridge');
  });

  // -------------------- 6. 契约防御 --------------------

  it('未注册策略的层执行 → 拒绝（禁止隐式策略）', async () => {
    await expect(
      service.executeWithFallback(FallbackLayer.REDIS, async () => 1, []),
    ).rejects.toThrow(InternalServerErrorException);
  });

  it('registerLayer 空 fallbacks → 拒绝注册', () => {
    const strategy = makeStrategy();
    strategy.fallbacks = [];
    expect(() => service.registerLayer(strategy)).toThrow(
      InternalServerErrorException,
    );
  });

  it('兜底执行函数超出策略声明 → 超出部分忽略（以声明为准）', async () => {
    service.registerLayer(makeStrategy());
    const extra = jest.fn(async () => 'extra');
    const outcome = await service.executeWithFallback(
      FallbackLayer.PUBLISH_CHANNEL,
      async () => {
        throw new Error('primary dead');
      },
      [async () => 'ok-fb1', extra],
    );

    expect(outcome.success).toBe(true);
    expect(outcome.channel).toBe('cookie_bridge'); // 第 1 兜底即成功，extra 未被调用
    expect(extra).not.toHaveBeenCalled();
  });

  it('兜底执行函数短于策略声明 → 余步标记 skipped 并继续', async () => {
    service.registerLayer(makeStrategy());
    const outcome = await service.executeWithFallback(
      FallbackLayer.PUBLISH_CHANNEL,
      async () => {
        throw new Error('primary dead');
      },
      [
        async () => {
          throw new Error('fb1 dead');
        },
      ], // 策略声明了 2 步，仅提供 1 步
    );

    expect(outcome.success).toBe(false);
    const lastTrace = outcome.traces[outcome.traces.length - 1];
    expect(lastTrace.channel).toBe('python_spawn');
    expect(lastTrace.skipped).toBe(true);
    expect(lastTrace.error).toContain('执行器未接入');
  });
});
