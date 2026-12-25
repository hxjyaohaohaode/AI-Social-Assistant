/**
 * PythonBridgeFallbackService — Python 桥接双通道接入统一兜底矩阵（deep-harden-fallback-matrix Task 3.2）
 *
 * 职责（链 B）：
 *   1. 注册 PYTHON_BRIDGE 层声明式策略（通道名对齐 fallback-strategy.types.ts 头部约定）：
 *        http_api（HttpClientService → Python FastAPI）→ spawn（SpawnRunnerService → Python CLI 子进程）
 *   2. 提供 executeBridgeCall：TaskDispatcher 的"HTTP 失败 → spawn"判定统一走矩阵
 *      executeWithFallback（此前散落在 _executeCookiePublish 内的隐式 try/catch 降级）
 *   3. 双通道健康探活：定时轻量 ping（HTTP GET /health + python 运行时可用性观测），
 *      探活即一次真实矩阵调用——失败计数驱动状态机进入 OPEN（熔断打开期业务调用 HTTP 0 次、
 *      直走 spawn），冷却期满后半开探测 HTTP，成功自动 recovered 回 CLOSED。
 *
 * 收编口径（策略配置单一事实源）：
 *   PYTHON_BRIDGE_FAILURE_THRESHOLD       默认 3（http-client 内部 CircuitBreaker 同源读取，Task 3.2 收编原硬编码 5）
 *   PYTHON_BRIDGE_COOLDOWN_SECONDS        默认 60（冷却期主链路 0 调用）
 *   PYTHON_BRIDGE_MAX_RETRIES             默认 0（通道内重试由 http-client 内部 3 次指数退避承担）
 *   PYTHON_BRIDGE_HALF_OPEN_PROBE_SECONDS 默认 30（半开探测限频）
 *   PYTHON_BRIDGE_PROBE_INTERVAL_SECONDS  默认 30（探活间隔；0=关闭探活，仅业务流量驱动状态机）
 *
 * 事件可观测：降级/恢复/双通道均失败由矩阵自动落 fallback_events（resourceId=taskId 或探活标识）。
 *
 * 信息时效：截至 2026-08-14
 */
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { execFile } from 'child_process';
import {
  FallbackMatrixService,
  FallbackOutcome,
} from '../../../common/fallback/fallback-matrix.service';
import { FallbackLayer } from '../../../common/fallback/fallback-strategy.types';
import { HttpClientService } from './http-client.service';

/** 探活调用的资源标识（fallback_events.resource_id） */
const PROBE_RESOURCE_ID = 'python-bridge-health-probe';

/** spawn 通道探活超时（ms） */
const PROBE_SPAWN_TIMEOUT_MS = 5000;

@Injectable()
export class PythonBridgeFallbackService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PythonBridgeFallbackService.name);
  private readonly pythonPath: string;
  private probeTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly fallbackMatrix: FallbackMatrixService,
    private readonly httpClient: HttpClientService,
    private readonly configService: ConfigService,
  ) {
    this.pythonPath = this.configService.get<string>('COOKIE_AUTO_PYTHON_PATH', 'python');
  }

  onModuleInit(): void {
    this.fallbackMatrix.registerLayer({
      layer: FallbackLayer.PYTHON_BRIDGE,
      primary: {
        channel: 'http_api',
        executor: 'HttpClientService',
        degradeCondition: 'Python FastAPI HTTP 调用失败（网络错误/超时/熔断）',
      },
      fallbacks: [
        {
          channel: 'spawn',
          executor: 'SpawnRunnerService',
          degradeCondition: 'HTTP 通道失败或熔断打开，降级 Python CLI 子进程直执行',
        },
      ],
      policy: {
        failureThreshold: this.configService.get<number>('PYTHON_BRIDGE_FAILURE_THRESHOLD', 3),
        cooldownSeconds: this.configService.get<number>('PYTHON_BRIDGE_COOLDOWN_SECONDS', 60),
        maxRetries: this.configService.get<number>('PYTHON_BRIDGE_MAX_RETRIES', 0),
        halfOpenProbeSeconds: this.configService.get<number>(
          'PYTHON_BRIDGE_HALF_OPEN_PROBE_SECONDS',
          30,
        ),
      },
    });
    this.logger.log('PYTHON_BRIDGE 兜底链已注册: http_api → spawn（双通道健康探活自动切换）');

    const intervalSeconds = this.configService.get<number>('PYTHON_BRIDGE_PROBE_INTERVAL_SECONDS', 30);
    if (intervalSeconds > 0) {
      this.probeTimer = setInterval(() => {
        this.probe().catch((err: unknown) => {
          this.logger.warn(`双通道探活调度异常: ${(err as Error).message}`);
        });
      }, intervalSeconds * 1000);
      this.probeTimer.unref?.();
      this.logger.log(`双通道健康探活已启动: interval=${intervalSeconds}s`);
    }
  }

  onModuleDestroy(): void {
    if (this.probeTimer) {
      clearInterval(this.probeTimer);
      this.probeTimer = null;
    }
  }

  /**
   * 业务桥接调用统一入口：HTTP 主链路 + spawn 兜底。
   *
   * 注意语义约定：
   *   - httpCall 正常返回（含业务 success=false 的结果）视为通道成功，不触发降级
   *     （业务失败如 cookie 过期，spawn 用同一凭据也会失败，降级无意义）
   *   - httpCall throw（网络错误/超时/内部熔断拒绝）视为通道失败，矩阵依序降级 spawnCall
   *   - spawnCall 业务失败应 throw（由调用方包装），使矩阵记录通道级失败明细
   */
  async executeBridgeCall<T>(
    resourceId: string,
    httpCall: () => Promise<T>,
    spawnCall: () => Promise<T>,
  ): Promise<FallbackOutcome<T>> {
    return this.fallbackMatrix.executeWithFallback(
      FallbackLayer.PYTHON_BRIDGE,
      httpCall,
      [spawnCall],
      { resourceId },
    );
  }

  /**
   * 双通道健康探活（一次真实矩阵调用驱动状态机）：
   *   - primary = HTTP GET /health（http-client 内部 skipCircuitBreaker，5s 超时）
   *   - fallback = python 运行时可用性观测（spawn 通道侧的健康信号）
   * 探活失败达阈值 → 层进入 OPEN（业务调用直走 spawn）；
   * 冷却期满探活探测成功 → recovered（业务调用回到 HTTP）。
   */
  private async probe(): Promise<void> {
    // 探活仅消费通道成败信号（结果丢弃），显式放宽 T=unknown 以同时容纳
    // healthCheck 的 PythonHealthResult 与 probeSpawnRuntime 的 { ok, channel }
    await this.fallbackMatrix.executeWithFallback<unknown>(
      FallbackLayer.PYTHON_BRIDGE,
      () => this.httpClient.healthCheck(),
      [() => this.probeSpawnRuntime()],
      { resourceId: PROBE_RESOURCE_ID },
    );
  }

  /** spawn 通道健康观测：验证 python 运行时可执行（不依赖 Python CLI 脚本存在） */
  private probeSpawnRuntime(): Promise<{ ok: true; channel: 'spawn' }> {
    return new Promise((resolve, reject) => {
      execFile(
        this.pythonPath,
        ['-c', 'print("bridge-probe-ok")'],
        { timeout: PROBE_SPAWN_TIMEOUT_MS },
        (err: Error | null) => {
          if (err) {
            reject(new Error(`spawn 通道探活失败: ${err.message}`));
            return;
          }
          resolve({ ok: true, channel: 'spawn' });
        },
      );
    });
  }
}
