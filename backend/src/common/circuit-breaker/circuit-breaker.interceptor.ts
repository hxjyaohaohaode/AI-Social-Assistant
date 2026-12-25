import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  ServiceUnavailableException,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable, throwError } from 'rxjs';
import { tap, catchError } from 'rxjs/operators';
import { CIRCUIT_BREAKER_KEY } from './circuit-breaker.decorator';

/**
 * 熔断器状态枚举
 * - CLOSED：正常放行，统计失败次数
 * - OPEN：直接拒绝请求，等待 resetTimeout 后进入 HALF_OPEN
 * - HALF_OPEN：允许有限请求试探，成功则 CLOSED，失败则重新 OPEN
 */
type BreakerState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

interface BreakerEntry {
  state: BreakerState;
  failureCount: number;
  /** 进入 OPEN 状态的时间戳（ms） */
  openedAt: number;
  /** HALF_OPEN 状态下是否已有试探请求在飞，用于限制只放行 1 个请求 */
  halfOpenInFlight: boolean;
}

/**
 * 熔断器拦截器
 *
 * 设计意图：
 * 1. 读取 @CircuitBreakerDecorator() 标记的方法，对其调用进行熔断保护
 * 2. 维护 per-method 的熔断状态（key = ControllerName.methodName），不同方法互不影响
 * 3. 状态机：CLOSED -> OPEN（失败达阈值）-> HALF_OPEN（超时后试探）-> CLOSED（成功）/ OPEN（失败）
 * 4. OPEN 状态直接抛出 ServiceUnavailableException，避免压垮下游 AI Provider
 * 5. HALF_OPEN 只允许 1 个试探请求通过（halfOpenInFlight 标志），防止试探期间被并发击穿
 *
 * 说明：本拦截器与 common/circuit-breaker/circuit-breaker.service.ts 中的 CircuitBreaker 类
 * 是两套独立机制。CircuitBreaker 类由各 AI Provider 手动实例化调用；本拦截器基于装饰器
 * 自动生效，供未来需要在 Service/Controller 方法上声明式启用的场景使用。
 */
@Injectable()
export class CircuitBreakerInterceptor implements NestInterceptor {
  /** 连续失败达到该阈值后熔断 */
  private static readonly FAILURE_THRESHOLD = 5;
  /** OPEN 状态持续时间（ms），超时后进入 HALF_OPEN */
  private static readonly RESET_TIMEOUT = 30000;
  /** HALF_OPEN 状态允许通过的试探请求数 */
  private static readonly HALF_OPEN_REQUESTS = 1;

  private readonly logger = new Logger(CircuitBreakerInterceptor.name);
  /** key = "ControllerName.methodName" */
  private readonly breakers = new Map<string, BreakerEntry>();

  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const enabled = this.reflector.getAllAndOverride<boolean>(CIRCUIT_BREAKER_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    // 未标记 @CircuitBreakerDecorator() 的方法直接放行
    if (!enabled) {
      return next.handle();
    }

    const key = this.buildKey(context);
    const entry = this.getOrCreate(key);

    // OPEN 状态超时后尝试转换为 HALF_OPEN
    this.maybeTransitionToHalfOpen(entry, key);

    if (entry.state === 'OPEN') {
      this.logger.warn(
        `熔断器开启 拒绝请求 method=${key} failures=${entry.failureCount}`,
      );
      throw this.createUnavailableException(key, entry);
    }

    // HALF_OPEN 状态：只允许 1 个试探请求通过
    if (entry.state === 'HALF_OPEN') {
      if (entry.halfOpenInFlight) {
        this.logger.warn(
          `熔断器半开 试探请求在飞 拒绝并发 method=${key}`,
        );
        throw this.createUnavailableException(key, entry);
      }
      entry.halfOpenInFlight = true;
    }

    return next.handle().pipe(
      tap(() => this.onSuccess(key, entry)),
      catchError((err: unknown) => {
        this.onFailure(key, entry, err);
        return throwError(() => err);
      }),
    );
  }

  private buildKey(context: ExecutionContext): string {
    const cls = context.getClass();
    const handler = context.getHandler();
    return `${cls?.name ?? 'Unknown'}.${handler?.name ?? 'anonymous'}`;
  }

  private getOrCreate(key: string): BreakerEntry {
    let entry = this.breakers.get(key);
    if (!entry) {
      entry = {
        state: 'CLOSED',
        failureCount: 0,
        openedAt: 0,
        halfOpenInFlight: false,
      };
      this.breakers.set(key, entry);
    }
    return entry;
  }

  /**
   * OPEN 状态持续超过 RESET_TIMEOUT 后转为 HALF_OPEN，允许试探
   */
  private maybeTransitionToHalfOpen(entry: BreakerEntry, key: string): void {
    if (entry.state !== 'OPEN') return;
    const elapsed = Date.now() - entry.openedAt;
    if (elapsed >= CircuitBreakerInterceptor.RESET_TIMEOUT) {
      entry.state = 'HALF_OPEN';
      entry.halfOpenInFlight = false;
      this.logger.log(`熔断器状态转换 OPEN->HALF_OPEN method=${key}`);
    }
  }

  private onSuccess(key: string, entry: BreakerEntry): void {
    if (entry.state === 'HALF_OPEN') {
      // 试探成功，恢复为 CLOSED
      entry.state = 'CLOSED';
      entry.failureCount = 0;
      entry.openedAt = 0;
      entry.halfOpenInFlight = false;
      this.logger.log(
        `熔断器状态转换 HALF_OPEN->CLOSED method=${key} 试探成功`,
      );
    } else if (entry.state === 'CLOSED' && entry.failureCount > 0) {
      // CLOSED 状态下成功则重置失败计数（采用"连续失败才触发"策略）
      entry.failureCount = 0;
    }
  }

  private onFailure(key: string, entry: BreakerEntry, err: unknown): void {
    const errMsg = err instanceof Error ? err.message : String(err);

    if (entry.state === 'HALF_OPEN') {
      // 试探失败，重新熔断
      entry.state = 'OPEN';
      entry.openedAt = Date.now();
      entry.halfOpenInFlight = false;
      this.logger.warn(
        `熔断器状态转换 HALF_OPEN->OPEN method=${key} 试探失败 err=${errMsg}`,
      );
      return;
    }

    if (entry.state === 'CLOSED') {
      entry.failureCount += 1;
      if (entry.failureCount >= CircuitBreakerInterceptor.FAILURE_THRESHOLD) {
        entry.state = 'OPEN';
        entry.openedAt = Date.now();
        this.logger.warn(
          `熔断器状态转换 CLOSED->OPEN method=${key} failures=${entry.failureCount} err=${errMsg}`,
        );
      }
    }
  }

  /**
   * 构造结构化的 503 异常
   * 注意：HttpExceptionFilter 会将响应统一为 { code, message, data: null }
   * 结构化细节通过日志保留，便于排查
   */
  private createUnavailableException(
    key: string,
    entry: BreakerEntry,
  ): ServiceUnavailableException {
    return new ServiceUnavailableException({
      code: 503,
      message: '服务熔断保护中，请稍后重试',
      data: {
        method: key,
        state: entry.state,
        failureCount: entry.failureCount,
        retryAfterMs: CircuitBreakerInterceptor.RESET_TIMEOUT,
      },
    });
  }
}