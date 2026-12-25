/**
 * FallbackMatrixService — 统一兜底矩阵骨架（deep-harden-fallback-matrix Wave 4 / Task 3.1）
 *
 * 8 层清单与 3.2-3.5 接入点约定（通道名必须与 fallback-strategy.types.ts 头部约定一致）：
 *   PUBLISH_CHANNEL  oauth_api → cookie_bridge → python_spawn → republish_queue          → Task 3.2
 *   PYTHON_BRIDGE    http_api → spawn → health_probe_switch → queue_buffer               → Task 3.2
 *   AI_PROVIDER      primary_key → backup_key → cross_provider → explicit_failure        → Task 3.3
 *   ACCOUNT_MATRIX   account_primary → group_healthy_substitute → proxy_pool → cooldown_reassign → Task 3.4
 *   EXECUTION_STATE  memory → postgres_persistent → redis_cache → restart_recovery_scan  → Task 3.5
 *   DATA_COLLECTION  platform_api → cookie_pool_crawl → resampled_retry → marked_unavailable → Task 3.2/3.4
 *   REDIS            primary_connection → pool_retry → readonly_degraded → fail_closed_503 → Task 3.2
 *   FRONTEND         primary_api → idempotent_retry → skeleton_partial → explicit_error_state → 前端侧配合
 *
 * 接入方式：各链路在自身模块初始化时 registerLayer(声明式策略)，
 * 调用点改为 executeWithFallback(layer, 主链路fn, [兜底fn...], { resourceId, traceId })。
 * 既有 cookie-bridge FallbackStrategyService / circuit-breaker / spawn 降级保留执行器角色，
 * 策略口径由 Task 3.2 起统一迁入本矩阵（本任务只建骨架，不改 cookie-bridge）。
 *
 * 状态机（对齐 common/circuit-breaker 语义，独立实现于矩阵层）：
 *   CLOSED：正常尝试主链路；主链路失败计连续失败数，达阈值转 OPEN
 *   OPEN  ：冷却期（cooldownSeconds）内直接走兜底链，不触碰主链路
 *   HALF_OPEN：冷却期满且探测限频已过 → 本次调用探测主链路；成功 → recovered + CLOSED；
 *             失败 → 回 OPEN（同一降级周期，不重复写 triggered），下次探测受
 *             halfOpenProbeSeconds 频率限制
 *
 * 事件语义（fallback_events.status）：
 *   triggered = 层进入 OPEN（每周期一次）或 CLOSED 态偶发降级由兜底承接（每次，对齐 cookie-bridge 现行为）
 *   recovered = OPEN/HALF_OPEN 周期后主链路探测成功
 *   failed    = 主链路与全部兜底通道均失败（需告警）
 *
 * 信息时效：截至 2026-08-14
 */
import { Injectable, Logger, InternalServerErrorException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { FallbackEventEntity } from './fallback-event.entity';
import {
  FallbackLayer,
  FallbackLayerStrategy,
  FallbackLayerSnapshot,
  FallbackLayerRuntimeState,
  FallbackExecutionContext,
} from './fallback-strategy.types';

/** 单通道尝试轨迹（对外可见） */
export interface FallbackAttemptTrace {
  channel: string;
  success: boolean;
  attempts: number;
  durationMs: number;
  error?: string;
  /** 因冷却期/探测限频跳过（仅主链路） */
  skipped?: boolean;
}

/** executeWithFallback 结构化结果 */
export interface FallbackOutcome<T> {
  success: boolean;
  /** 最终成功通道（全链失败为 null） */
  channel: string | null;
  value?: T;
  /** 全链失败时的聚合错误 */
  error?: FallbackChainError;
  /** 本次执行是否由兜底通道承接 */
  degraded: boolean;
  traces: FallbackAttemptTrace[];
  totalDurationMs: number;
}

/** 全链失败聚合错误（最终失败态，含各步明细） */
export class FallbackChainError extends Error {
  readonly layer: FallbackLayer;
  readonly traces: FallbackAttemptTrace[];

  constructor(layer: FallbackLayer, traces: FallbackAttemptTrace[]) {
    super(
      `兜底矩阵全链失败 [layer=${layer}]: ` +
        traces.map((t) => `${t.channel}${t.skipped ? '(skipped)' : ''}=${t.error ?? 'ok'}`).join(' | '),
    );
    this.name = 'FallbackChainError';
    this.layer = layer;
    this.traces = traces;
  }
}

/** 层运行时状态（内存态；3.5 接入 EXECUTION_STATE 层后可迁持久化） */
interface LayerRuntime {
  state: FallbackLayerRuntimeState;
  consecutiveFailures: number;
  openedAt: number | null;
  lastProbeAt: number | null;
  /** 存在未恢复的 OPEN 周期 triggered 事件（防同周期重复写） */
  activeTrigger: boolean;
}

/** 单通道执行结果（内部） */
interface ChannelResult<T> {
  trace: FallbackAttemptTrace;
  value?: T;
}

/** reason 摘要截断长度（防超长错误堆栈写库） */
const REASON_MAX_LENGTH = 500;

@Injectable()
export class FallbackMatrixService {
  private readonly logger = new Logger(FallbackMatrixService.name);
  private readonly strategies = new Map<FallbackLayer, FallbackLayerStrategy>();
  private readonly runtimes = new Map<FallbackLayer, LayerRuntime>();

  constructor(
    @InjectRepository(FallbackEventEntity)
    private readonly eventRepo: Repository<FallbackEventEntity>,
  ) {}

  /**
   * 注册（或覆盖）一层的声明式策略。未注册的层禁止执行（spec：禁止隐式策略散落）。
   */
  registerLayer(strategy: FallbackLayerStrategy): void {
    if (strategy.fallbacks.length === 0) {
      throw new InternalServerErrorException(
        `兜底策略非法 [layer=${strategy.layer}]: fallbacks 至少 1 步`,
      );
    }
    this.strategies.set(strategy.layer, strategy);
    this.runtimes.set(strategy.layer, {
      state: 'CLOSED',
      consecutiveFailures: 0,
      openedAt: null,
      lastProbeAt: null,
      activeTrigger: false,
    });
    this.logger.log(
      `兜底策略已注册: layer=${strategy.layer} chain=${strategy.primary.channel}→` +
        `${strategy.fallbacks.map((f) => f.channel).join('→')}`,
    );
  }

  /** 层状态快照（监控/接入方只读视图）。未注册返回 null。 */
  getLayerSnapshot(layer: FallbackLayer): FallbackLayerSnapshot | null {
    const strategy = this.strategies.get(layer);
    const runtime = this.runtimes.get(layer);
    if (!strategy || !runtime) return null;
    return {
      layer,
      state: runtime.state,
      consecutiveFailures: runtime.consecutiveFailures,
      activeChannel:
        runtime.state === 'CLOSED'
          ? strategy.primary.channel
          : strategy.fallbacks[0].channel,
      openedAt: runtime.openedAt,
    };
  }

  /**
   * 依序尝试主链路与兜底链，返回结构化 outcome。
   * 通道命名与重试上限以 registerLayer 注册的策略为准；
   * fallbacks 按索引对应策略声明：短于声明的余步跳过，超出部分忽略。
   */
  async executeWithFallback<T>(
    layer: FallbackLayer,
    primary: () => Promise<T>,
    fallbacks: Array<() => Promise<T>>,
    context?: FallbackExecutionContext,
  ): Promise<FallbackOutcome<T>> {
    const strategy = this.strategies.get(layer);
    const runtime = this.runtimes.get(layer);
    if (!strategy || !runtime) {
      throw new InternalServerErrorException(
        `兜底层未注册策略 [layer=${layer}]，须先 registerLayer（禁止隐式策略）`,
      );
    }

    const startedAt = Date.now();
    const traces: FallbackAttemptTrace[] = [];
    const wasDegradedState = runtime.state !== 'CLOSED';

    // ---- 1. 主链路（冷却期跳过 / 半开探测）----
    let primaryResult: ChannelResult<T> | null = null;
    if (this.shouldSkipPrimary(strategy, runtime)) {
      traces.push({
        channel: strategy.primary.channel,
        success: false,
        attempts: 0,
        durationMs: 0,
        error: `冷却期/探测限频内跳过主链路 (state=${runtime.state})`,
        skipped: true,
      });
    } else {
      primaryResult = await this.tryChannel(
        strategy.primary.channel,
        primary,
        strategy.policy.maxRetries,
      );
      traces.push(primaryResult.trace);
    }

    // ---- 2. 主链路成功 → 恢复闭环 ----
    if (primaryResult?.trace.success) {
      return await this.buildPrimarySuccess(
        layer, strategy, runtime, primaryResult,
        traces, startedAt, wasDegradedState, context,
      );
    }

    // ---- 3. 主链路真实失败（非跳过）→ 计数/熔断/事件 ----
    if (primaryResult) {
      await this.applyPrimaryFailure(layer, strategy, runtime, primaryResult, startedAt, context);
    }

    // ---- 4. 兜底链依序尝试 ----
    const fallbackOutcome = await this.tryFallbackChain(
      layer, strategy, runtime, primaryResult, fallbacks, traces, startedAt, context,
    );
    if (fallbackOutcome) return fallbackOutcome;

    // ---- 5. 全链失败 ----
    return await this.buildChainFailure(layer, strategy, traces, startedAt, context);
  }

  /**
   * 冷却期内 / 半开探测限频内 → 跳过主链路；
   * 冷却期满且限频已过 → 转 HALF_OPEN（本次调用即探测）。
   */
  private shouldSkipPrimary(
    strategy: FallbackLayerStrategy,
    runtime: LayerRuntime,
  ): boolean {
    if (runtime.state === 'CLOSED') return false;
    const now = Date.now();
    const cooldownElapsed =
      runtime.openedAt !== null &&
      now - runtime.openedAt >= strategy.policy.cooldownSeconds * 1000;
    const probeAllowed =
      runtime.lastProbeAt === null ||
      now - runtime.lastProbeAt >= strategy.policy.halfOpenProbeSeconds * 1000;
    if (cooldownElapsed && probeAllowed) {
      runtime.state = 'HALF_OPEN';
      runtime.lastProbeAt = now;
      return false;
    }
    return true;
  }

  /** 执行单通道（通道内重试，最多 maxRetries + 1 次），成功携带 value */
  private async tryChannel<T>(
    channel: string,
    executor: () => Promise<T>,
    maxRetries: number,
  ): Promise<ChannelResult<T>> {
    const start = Date.now();
    const maxAttempts = maxRetries + 1;
    let lastError = '';
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const value = await executor();
        return { trace: { channel, success: true, attempts: attempt, durationMs: Date.now() - start }, value };
      } catch (err) {
        lastError = (err as Error).message ?? String(err);
      }
    }
    return {
      trace: {
        channel,
        success: false,
        attempts: maxAttempts,
        durationMs: Date.now() - start,
        error: lastError.slice(0, REASON_MAX_LENGTH),
      },
    };
  }

  /** 主链路成功：失败清零 + 恢复事件（仅 OPEN 周期后） */
  private async buildPrimarySuccess<T>(
    layer: FallbackLayer,
    strategy: FallbackLayerStrategy,
    runtime: LayerRuntime,
    primaryResult: ChannelResult<T>,
    traces: FallbackAttemptTrace[],
    startedAt: number,
    wasDegradedState: boolean,
    context: FallbackExecutionContext | undefined,
  ): Promise<FallbackOutcome<T>> {
    const previousFailures = runtime.consecutiveFailures;
    runtime.state = 'CLOSED';
    runtime.consecutiveFailures = 0;
    runtime.openedAt = null;
    runtime.lastProbeAt = null;
    runtime.activeTrigger = false;
    if (wasDegradedState) {
      await this.writeEvent({
        layer,
        channel: strategy.primary.channel,
        fallbackChannel: null,
        reason: `半开探测主链路成功，链路恢复（降级前连续失败 ${previousFailures} 次）`,
        status: 'recovered',
        resourceId: context?.resourceId ?? null,
        traceId: context?.traceId ?? null,
        startedAt: new Date(startedAt),
      });
    }
    return {
      success: true,
      channel: strategy.primary.channel,
      value: primaryResult.value,
      degraded: false,
      traces,
      totalDurationMs: Date.now() - startedAt,
    };
  }

  /**
   * 主链路真实失败处理：连续失败计数；
   * 达阈值且原为 CLOSED → 转 OPEN + triggered 事件（每周期一次）；
   * 半开探测失败（HALF_OPEN）→ 回 OPEN（同一降级周期，不重复写 triggered）。
   */
  private async applyPrimaryFailure(
    layer: FallbackLayer,
    strategy: FallbackLayerStrategy,
    runtime: LayerRuntime,
    primaryResult: ChannelResult<unknown>,
    startedAt: number,
    context: FallbackExecutionContext | undefined,
  ): Promise<void> {
    runtime.consecutiveFailures += 1;
    if (runtime.consecutiveFailures < strategy.policy.failureThreshold) {
      return;
    }
    if (runtime.state === 'CLOSED') {
      runtime.state = 'OPEN';
      runtime.openedAt = Date.now();
      if (!runtime.activeTrigger) {
        runtime.activeTrigger = true;
        await this.writeEvent({
          layer,
          channel: strategy.primary.channel,
          fallbackChannel: strategy.fallbacks[0].channel,
          reason: `主链路连续失败 ${runtime.consecutiveFailures} 次（阈值 ${strategy.policy.failureThreshold}），进入冷却: ${primaryResult.trace.error ?? 'unknown'}`,
          status: 'triggered',
          resourceId: context?.resourceId ?? null,
          traceId: context?.traceId ?? null,
          startedAt: new Date(startedAt),
        });
      }
    } else if (runtime.state === 'HALF_OPEN') {
      runtime.state = 'OPEN';
    }
  }

  /** 兜底链依序尝试；成功返回 outcome，全失败返回 null */
  private async tryFallbackChain<T>(
    layer: FallbackLayer,
    strategy: FallbackLayerStrategy,
    runtime: LayerRuntime,
    primaryResult: ChannelResult<T> | null,
    fallbacks: Array<() => Promise<T>>,
    traces: FallbackAttemptTrace[],
    startedAt: number,
    context: FallbackExecutionContext | undefined,
  ): Promise<FallbackOutcome<T> | null> {
    const usable = fallbacks.slice(0, strategy.fallbacks.length);
    if (fallbacks.length > strategy.fallbacks.length) {
      this.logger.warn(`兜底执行函数多于策略声明，超出部分忽略 [layer=${layer}]`);
    }
    for (let i = 0; i < strategy.fallbacks.length; i += 1) {
      const step = strategy.fallbacks[i];
      const executor = usable[i];
      if (!executor) {
        traces.push({ channel: step.channel, success: false, attempts: 0, durationMs: 0, error: '执行器未接入（策略已声明，调用方未提供）', skipped: true });
        continue;
      }
      const result = await this.tryChannel(step.channel, executor, strategy.policy.maxRetries);
      traces.push(result.trace);
      if (result.trace.success) {
        await this.recordClosedStateDegradation(layer, strategy, runtime, primaryResult, step.channel, startedAt, context);
        return {
          success: true,
          channel: step.channel,
          value: result.value,
          degraded: true,
          traces,
          totalDurationMs: Date.now() - startedAt,
        };
      }
    }
    return null;
  }

  /** CLOSED 态偶发降级：记录 triggered（真实降级行为，每次记录） */
  private async recordClosedStateDegradation<T>(
    layer: FallbackLayer,
    strategy: FallbackLayerStrategy,
    runtime: LayerRuntime,
    primaryResult: ChannelResult<T> | null,
    fallbackChannel: string,
    startedAt: number,
    context: FallbackExecutionContext | undefined,
  ): Promise<void> {
    if (runtime.state !== 'CLOSED' || runtime.activeTrigger) return;
    await this.writeEvent({
      layer,
      channel: strategy.primary.channel,
      fallbackChannel,
      reason: `主链路失败由兜底承接（未达熔断阈值 ${strategy.policy.failureThreshold}）: ${primaryResult?.trace.error ?? 'unknown'}`,
      status: 'triggered',
      resourceId: context?.resourceId ?? null,
      traceId: context?.traceId ?? null,
      startedAt: new Date(startedAt),
    });
  }

  /** 全链失败：failed 事件 + 聚合错误 */
  private async buildChainFailure<T>(
    layer: FallbackLayer,
    strategy: FallbackLayerStrategy,
    traces: FallbackAttemptTrace[],
    startedAt: number,
    context: FallbackExecutionContext | undefined,
  ): Promise<FallbackOutcome<T>> {
    await this.writeEvent({
      layer,
      channel: strategy.primary.channel,
      fallbackChannel: strategy.fallbacks[strategy.fallbacks.length - 1].channel,
      reason: `主链路与全部兜底通道均失败: ${traces.map((t) => `${t.channel}: ${t.error}`).join(' | ')}`,
      status: 'failed',
      resourceId: context?.resourceId ?? null,
      traceId: context?.traceId ?? null,
      startedAt: new Date(startedAt),
    });
    return {
      success: false,
      channel: null,
      error: new FallbackChainError(layer, traces),
      degraded: true,
      traces,
      totalDurationMs: Date.now() - startedAt,
    };
  }

  /** 事件落库 + 分级日志；写库失败不阻断业务（仅 error 日志告警） */
  private async writeEvent(input: {
    layer: FallbackLayer;
    channel: string;
    fallbackChannel: string | null;
    reason: string;
    status: 'triggered' | 'recovered' | 'failed';
    resourceId: string | null;
    traceId: string | null;
    startedAt: Date;
  }): Promise<void> {
    const event = this.eventRepo.create({
      layer: input.layer,
      channel: input.channel,
      fallbackChannel: input.fallbackChannel,
      reason: input.reason.slice(0, REASON_MAX_LENGTH),
      status: input.status,
      resourceId: input.resourceId,
      traceId: input.traceId,
      startedAt: input.startedAt,
      ...(input.status === 'recovered' ? { recoveredAt: new Date() } : {}),
    });
    const log = input.status === 'failed'
      ? this.logger.error.bind(this.logger)
      : this.logger.warn.bind(this.logger);
    log(
      `兜底事件 [${input.status}] layer=${input.layer} channel=${input.channel}` +
        ` fallback=${input.fallbackChannel ?? '-'} resource=${input.resourceId ?? '-'}: ${input.reason}`,
    );
    try {
      await this.eventRepo.save(event);
    } catch (err) {
      this.logger.error(
        `兜底事件落库失败（不阻断业务）[${input.status}] layer=${input.layer}: ${(err as Error).message}`,
      );
    }
  }
}
