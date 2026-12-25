import { Repository } from 'typeorm';
import { FallbackEventEntity } from '../../../common/fallback/fallback-event.entity';
import {
  FallbackMatrixService,
  FallbackChainError,
} from '../../../common/fallback/fallback-matrix.service';
import { FallbackLayer } from '../../../common/fallback/fallback-strategy.types';
import { PythonBridgeFallbackService } from './python-bridge-fallback.service';

/**
 * PythonBridgeFallbackService 单元测试（deep-harden-fallback-matrix Task 3.2）
 *
 * 故障注入场景（spec 验证要求）：
 *   b) 杀 Python HTTP（mock 拒连）→ spawn 通道接管
 *   - HTTP 正常返回（含业务失败结果）不触发降级（通道成功≠业务成功）
 *   - 双通道均失败 → 明确 success=false + FallbackChainError + failed 事件
 *   - 双通道健康探活：探活失败计数驱动状态机 OPEN → 熔断打开期业务 HTTP 0 次调用直走 spawn
 *   - 半开探测恢复：冷却期满探活成功 → recovered 事件 → 业务调用回到 HTTP
 *
 * 外部依赖全部 mock：HttpClientService（Python FastAPI HTTP）/ child_process execFile（spawn 探活）。
 * 真实 Python 子系统启停无法在单测中执行，以 mock 注入逼近，标注"待生产实测"。
 *
 * 信息时效：截至 2026-08-14
 */

const BASE_MS = 1_780_000_000_000;

type EventRepoMock = { create: jest.Mock; save: jest.Mock };

function makeEventRepo(): { repo: EventRepoMock; savedEvents: unknown[] } {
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

describe('PythonBridgeFallbackService (Task 3.2 Python 桥接双通道)', () => {
  let matrix: FallbackMatrixService;
  let eventRepo: EventRepoMock;
  let savedEvents: unknown[];
  let healthCheck: jest.Mock;
  let service: PythonBridgeFallbackService;
  let dateNowSpy: jest.SpyInstance;
  let probeSpawnSpy: jest.SpyInstance;

  const setNow = (seconds: number): void => {
    dateNowSpy.mockReturnValue(BASE_MS + seconds * 1000);
  };

  /** 手动触发一次探活（生产环境由 setInterval 驱动，测试中关闭定时器改为手动） */
  const runProbe = (): Promise<void> =>
    (service as unknown as { probe: () => Promise<void> }).probe();

  const buildService = (configValues: Record<string, number> = {}): PythonBridgeFallbackService => {
    const configGet = jest.fn((key: string, defaultValue: number | string) =>
      (key in configValues ? configValues[key] : defaultValue) as number,
    );
    return new PythonBridgeFallbackService(
      matrix,
      { healthCheck } as never,
      { get: configGet } as never,
    );
  };

  beforeEach(() => {
    ({ repo: eventRepo, savedEvents } = makeEventRepo());
    matrix = new FallbackMatrixService(eventRepo as unknown as Repository<FallbackEventEntity>);
    healthCheck = jest.fn();
    dateNowSpy = jest.spyOn(Date, 'now');
    setNow(0);
    service = buildService({ PYTHON_BRIDGE_PROBE_INTERVAL_SECONDS: 0 });
    // 探活默认 spy：spawn 探测失败（双通道均不可用观测）；定时器关闭（测试手动驱动 probe）
    probeSpawnSpy = jest
      .spyOn(
        service as unknown as { probeSpawnRuntime: () => Promise<{ ok: true; channel: 'spawn' }> },
        'probeSpawnRuntime',
      )
      .mockRejectedValue(new Error('spawn 通道探活失败: python not found'));
    service.onModuleInit();
  });

  afterEach(() => {
    service.onModuleDestroy();
    dateNowSpy.mockRestore();
    jest.restoreAllMocks();
  });

  describe('策略注册', () => {
    it('注册 PYTHON_BRIDGE 层：主链路 http_api，兜底 spawn，通道名对齐骨架约定', () => {
      const snapshot = matrix.getLayerSnapshot(FallbackLayer.PYTHON_BRIDGE);
      expect(snapshot).not.toBeNull();
      expect(snapshot?.state).toBe('CLOSED');
      expect(snapshot?.activeChannel).toBe('http_api');
    });

    it('探活间隔配置为 0 时不启动定时器（探活可关闭，仅业务流量驱动状态机）', () => {
      const probeIntervalService = buildService({ PYTHON_BRIDGE_PROBE_INTERVAL_SECONDS: 0 });
      probeIntervalService.onModuleInit();
      probeIntervalService.onModuleDestroy();
      // 无定时器句柄即未启动（不抛错、无悬挂 handle）
      expect((probeIntervalService as unknown as { probeTimer: unknown }).probeTimer).toBeNull();
    });
  });

  describe('故障注入 b) 杀 Python HTTP → spawn 接管', () => {
    it('HTTP 拒连（ECONNREFUSED）→ channel=spawn，degraded=true，triggered 事件', async () => {
      const httpCall = jest.fn().mockRejectedValue(
        Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:8100'), { code: 'ECONNREFUSED' }),
      );
      const spawnCall = jest.fn().mockResolvedValue({ success: true, platform_content_id: 'sp-1' });

      const outcome = await service.executeBridgeCall('task-1', httpCall, spawnCall);

      expect(outcome.success).toBe(true);
      expect(outcome.channel).toBe('spawn');
      expect(outcome.degraded).toBe(true);
      expect(httpCall).toHaveBeenCalledTimes(1);
      expect(spawnCall).toHaveBeenCalledTimes(1);
      expect(outcome.traces.map((t) => t.channel)).toEqual(['http_api', 'spawn']);

      const triggered = savedEvents.find(
        (e) => (e as { status: string }).status === 'triggered',
      ) as { fallbackChannel: string } | undefined;
      expect(triggered?.fallbackChannel).toBe('spawn');
    });

    it('HTTP 正常返回（含业务失败结果）不降级（通道成功≠业务成功）', async () => {
      const httpCall = jest
        .fn()
        .mockResolvedValue({ success: false, error_message: 'cookie expired' });
      const spawnCall = jest.fn();

      const outcome = await service.executeBridgeCall('task-2', httpCall, spawnCall);

      expect(outcome.channel).toBe('http_api');
      expect(outcome.degraded).toBe(false);
      expect(spawnCall).not.toHaveBeenCalled();
      // 通道成功但业务失败由调用方判定（此处只验证矩阵不误降级）
      expect((outcome.value as { success: boolean }).success).toBe(false);
    });

    it('双通道均失败：success=false + FallbackChainError + failed 事件（禁止假成功）', async () => {
      const httpCall = jest.fn().mockRejectedValue(new Error('ETIMEDOUT'));
      const spawnCall = jest.fn().mockRejectedValue(new Error('退出码 1: playwright crash'));

      const outcome = await service.executeBridgeCall('task-3', httpCall, spawnCall);

      expect(outcome.success).toBe(false);
      expect(outcome.error).toBeInstanceOf(FallbackChainError);
      expect(outcome.error?.message).toContain('http_api');
      expect(outcome.error?.message).toContain('spawn');
      const failed = savedEvents.find(
        (e) => (e as { status: string }).status === 'failed',
      ) as { layer: string } | undefined;
      expect(failed?.layer).toBe('PYTHON_BRIDGE');
    });
  });

  describe('双通道健康探活驱动状态机', () => {
    it('探活失败达阈值（3 次）→ OPEN：业务调用 HTTP 0 次直走 spawn', async () => {
      // 探活：HTTP 拒连 + spawn 探测失败（双通道均不可用的观测）
      healthCheck.mockRejectedValue(new Error('connect ECONNREFUSED'));
      for (let i = 0; i < 3; i += 1) {
        await runProbe();
      }
      expect(matrix.getLayerSnapshot(FallbackLayer.PYTHON_BRIDGE)?.state).toBe('OPEN');

      // 业务调用：熔断打开期 HTTP 主链路 0 次调用，spawn 直接承接
      const httpCall = jest.fn().mockRejectedValue(new Error('should not be called'));
      const spawnCall = jest.fn().mockResolvedValue({ success: true, platform_content_id: 'sp-2' });

      const outcome = await service.executeBridgeCall('task-4', httpCall, spawnCall);

      expect(httpCall).not.toHaveBeenCalled();
      expect(outcome.channel).toBe('spawn');
      expect(outcome.traces[0]).toMatchObject({ channel: 'http_api', skipped: true });
    });

    it('探活观测"HTTP 挂、spawn 活"：由 spawn 承接探活 → triggered 降级事件可查', async () => {
      healthCheck.mockRejectedValue(new Error('ECONNREFUSED'));
      // 覆盖探活默认 spy：spawn 探测成功（python 运行时可用）
      probeSpawnSpy.mockResolvedValue({ ok: true, channel: 'spawn' });

      await runProbe();

      const triggered = savedEvents.find(
        (e) => (e as { status: string }).status === 'triggered',
      ) as { fallbackChannel: string; reason: string } | undefined;
      expect(triggered?.fallbackChannel).toBe('spawn');
      expect(triggered?.reason).toContain('主链路失败由兜底承接');
    });

    it('冷却期满半开探活成功 → recovered 事件 + 业务调用回到 HTTP', async () => {
      healthCheck.mockRejectedValue(new Error('ECONNREFUSED'));
      for (let i = 0; i < 3; i += 1) {
        await runProbe();
      }
      expect(matrix.getLayerSnapshot(FallbackLayer.PYTHON_BRIDGE)?.state).toBe('OPEN');

      // 冷却 60s 满 + 半开限频 30s → 探活转半开并探测成功
      setNow(120);
      healthCheck.mockResolvedValue({ status: 'ok', version: '1.0.0', uptime_seconds: 10 });
      await runProbe();

      expect(matrix.getLayerSnapshot(FallbackLayer.PYTHON_BRIDGE)?.state).toBe('CLOSED');
      const recovered = savedEvents.find(
        (e) => (e as { status: string }).status === 'recovered',
      ) as { channel: string } | undefined;
      expect(recovered?.channel).toBe('http_api');

      // 业务调用回到 HTTP 主链路
      const httpCall = jest.fn().mockResolvedValue({ success: true });
      const spawnCall = jest.fn();
      const outcome = await service.executeBridgeCall('task-5', httpCall, spawnCall);
      expect(outcome.channel).toBe('http_api');
      expect(spawnCall).not.toHaveBeenCalled();
    });
  });
});
