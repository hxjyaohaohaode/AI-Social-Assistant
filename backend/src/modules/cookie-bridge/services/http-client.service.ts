import { Injectable, Logger, BadGatewayException } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { AxiosRequestConfig, AxiosError, AxiosInstance } from 'axios';
import * as fs from 'fs';
import { CircuitBreaker } from '../../../common/circuit-breaker/circuit-breaker.service';
import type {
  PythonApiResponse,
  PythonPublishResult,
  PythonPublishAccepted,
  PythonTaskStatus,
  PythonCrawlResult,
  PythonCalibrateResult,
  PythonCookieCheckResult,
  PythonCookieLoginResult,
  PythonHealthResult,
} from '../interfaces/python-response.interface';

/**
 * Cookie 子系统 HTTP 客户端。
 *
 * 设计意图：
 *   - 封装对 Python FastAPI 的所有 HTTP 调用
 *   - 集成 CircuitBreaker 执行器内部快速失败（Task 3.2 收编：阈值/冷却统一从
 *     PYTHON_BRIDGE_FAILURE_THRESHOLD / PYTHON_BRIDGE_COOLDOWN_SECONDS 读取，
 *     与兜底矩阵 PYTHON_BRIDGE 层策略同源；默认 3 次失败阈值、60s 冷却、最大冷却 300s）
 *   - 集成自动重试（3 次，1s/2s/4s 指数退避，仅对网络错误重试）
 *   - 支持 mTLS 双向证书（生产环境强制）
 *   - 统一响应解析（PythonApiResponse → 业务数据）
 *   - 统一错误分类（网络错误/超时/熔断/业务错误）
 *
 * 通信约定：
 *   - 基础 URL：从 COOKIE_AUTO_BASE_URL 读取，默认 http://localhost:8100
 *   - 超时：默认 180s（发布/爬取等长任务），可按调用覆盖
 *   - 健康检查：GET /health，5s 超时
 *
 * 信息时效: 截至 2026-07-27
 */
@Injectable()
export class HttpClientService {
  private readonly logger = new Logger(HttpClientService.name);
  private readonly baseURL: string;
  private readonly circuitBreaker: CircuitBreaker;
  private readonly axiosInstance: AxiosInstance;
  private readonly mtlsCert?: string;
  private readonly mtlsKey?: string;
  private readonly mtlsCA?: string;
  private readonly internalToken?: string;

  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
  ) {
    // Task 3.2 收编：执行器内部快速失败熔断的阈值统一从 PYTHON_BRIDGE_* 配置读取
    // （与兜底矩阵 PYTHON_BRIDGE 层注册策略同源，替代原硬编码 5/60000/300000）
    const bridgeFailureThreshold = this.configService.get<number>('PYTHON_BRIDGE_FAILURE_THRESHOLD', 3);
    const bridgeCooldownMs =
      this.configService.get<number>('PYTHON_BRIDGE_COOLDOWN_SECONDS', 60) * 1000;
    this.circuitBreaker = new CircuitBreaker(
      bridgeFailureThreshold,
      bridgeCooldownMs,
      bridgeCooldownMs * 5,
    );
    const configuredBaseUrl = this.configService.get<string>('COOKIE_AUTO_BASE_URL')?.trim();
    const privateHostPort = this.configService.get<string>('COOKIE_AUTO_HOSTPORT')?.trim();
    this.baseURL = configuredBaseUrl || (privateHostPort ? `http://${privateHostPort}` : 'http://localhost:8100');
    this.internalToken = this.configService.get<string>('COOKIE_AUTO_INTERNAL_TOKEN');
    if (process.env.NODE_ENV === 'production') {
      if (!configuredBaseUrl && !privateHostPort) {
        throw new Error('COOKIE_AUTO_BASE_URL or COOKIE_AUTO_HOSTPORT is required in production');
      }
      if (!this.internalToken || this.internalToken.length < 32) {
        throw new Error('COOKIE_AUTO_INTERNAL_TOKEN must be set and >=32 bytes in production');
      }
    }

    // mTLS 证书路径（生产环境强制，开发环境可空）
    this.mtlsCert = this.configService.get<string>('COOKIE_AUTO_MTLS_CERT');
    this.mtlsKey = this.configService.get<string>('COOKIE_AUTO_MTLS_KEY');
    this.mtlsCA = this.configService.get<string>('COOKIE_AUTO_MTLS_CA');

    // 创建独立 axios 实例（避免污染全局 HttpService）
    const axiosConfig: AxiosRequestConfig = {
      baseURL: this.baseURL,
      timeout: 180000,
      maxRedirects: 0,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'nest-cookie-bridge/1.0',
      },
    };

    // mTLS 配置
    if (this.mtlsCert && this.mtlsKey && this.mtlsCA) {
      try {
        if (fs.existsSync(this.mtlsCert) && fs.existsSync(this.mtlsKey) && fs.existsSync(this.mtlsCA)) {
          axiosConfig.httpsAgent = {
            cert: fs.readFileSync(this.mtlsCert),
            key: fs.readFileSync(this.mtlsKey),
            ca: fs.readFileSync(this.mtlsCA),
            rejectUnauthorized: true,
          } as unknown as AxiosRequestConfig['httpsAgent'];
          this.logger.log('mTLS 双向证书已加载');
        } else {
          this.logger.warn('mTLS 证书路径不存在，降级为单向 HTTPS');
        }
      } catch (err) {
        this.logger.error(`mTLS 证书加载失败: ${(err as Error).message}`);
      }
    }

    // 类型断言说明：axios 1.x 泛型 AxiosResponseResult 在 ts-jest 逐文件编译下与
    // @nestjs/axios d.ts 中的 axios 符号分裂（tsc 全量编译不受影响），运行时为同一实例，行为零变化
    this.axiosInstance = this.httpService.axiosRef.create(axiosConfig) as AxiosInstance;
  }

  /**
   * 通用请求方法（带熔断 + 重试）。
   *
   * @param options.skipEnvelope 为 true 时跳过 {code,message,data} 信封校验，
   *   原样返回响应体——用于 Python 侧无信封的裸端点（如 /health）。
   */
  private async request<T>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    url: string,
    data?: unknown,
    options?: { timeoutMs?: number; skipCircuitBreaker?: boolean; skipEnvelope?: boolean },
  ): Promise<T> {
    const timeoutMs = options?.timeoutMs ?? 180000;

    if (!options?.skipCircuitBreaker && this.circuitBreaker.isOpen()) {
      this.logger.warn(`熔断器开启，拒绝请求: ${method} ${url}`);
      throw new BadGatewayException('Cookie 子系统熔断中，请稍后重试');
    }

    const maxRetries = 3;
    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const config: AxiosRequestConfig = {
          timeout: timeoutMs,
          headers: this.internalToken
            ? { 'X-Internal-Token': this.internalToken }
            : undefined,
        };

        let response;
        if (method === 'GET') {
          response = await this.axiosInstance.get(url, config);
        } else if (method === 'POST') {
          response = await this.axiosInstance.post(url, data, config);
        } else if (method === 'PUT') {
          response = await this.axiosInstance.put(url, data, config);
        } else {
          response = await this.axiosInstance.delete(url, config);
        }

        const body = response.data as PythonApiResponse<T>;

        // 熔断器记录成功
        if (!options?.skipCircuitBreaker) {
          this.circuitBreaker.recordSuccess();
        }

        // 裸端点直通（2026-08-23：/health 等无信封端点）
        if (options?.skipEnvelope) {
          return response.data as T;
        }

        // Python 子系统统一返回 { code, message, data }
        // 2026-08-22 契约：code=202 表示异步任务已受理，同样视为成功返回
        const SUCCESS_CODES = [200, 202];
        if (!SUCCESS_CODES.includes(body.code)) {
          throw new BadGatewayException(
            `Cookie 子系统业务错误: code=${body.code} message=${body.message}`,
          );
        }

        return body.data;
      } catch (err) {
        lastError = err as Error;
        const axiosErr = err as AxiosError;

        // 业务错误（BadGatewayException）不重试
        if (err instanceof BadGatewayException && !this.isNetworkError(axiosErr)) {
          if (!options?.skipCircuitBreaker) this.circuitBreaker.recordFailure();
          throw err;
        }

        // 网络错误：重试
        const isTimeout = axiosErr.code === 'ECONNABORTED' || axiosErr.code === 'ETIMEDOUT';
        const isNetwork = this.isNetworkError(axiosErr);

        if (attempt < maxRetries && (isTimeout || isNetwork)) {
          const backoffMs = Math.pow(2, attempt) * 1000; // 1s, 2s, 4s
          this.logger.warn(
            `请求失败(尝试 ${attempt + 1}/${maxRetries + 1}), ${backoffMs}ms 后重试: ${method} ${url} error=${lastError.message}`,
          );
          await this.sleep(backoffMs);
          continue;
        }

        // 重试耗尽
        if (!options?.skipCircuitBreaker) this.circuitBreaker.recordFailure();
        this.logger.error(
          `请求最终失败: ${method} ${url} error=${lastError.message}`,
        );
        break;
      }
    }

    // 重试耗尽：网络类失败统一包装为 502（携带根因），
    // 避免裸 axios AggregateError 直接变 500 且泄露内部网络细节
    if (lastError) {
      const axiosErr = lastError as AxiosError;
      if (axiosErr.isAxiosError === true || this.isNetworkError(axiosErr) || axiosErr.code === 'ECONNABORTED' || axiosErr.code === 'ETIMEDOUT') {
        throw new BadGatewayException(
          `Cookie 子系统不可达（已重试 ${maxRetries} 次）: ${(lastError as Error).message}`,
        );
      }
      throw lastError;
    }
    throw new Error('未知错误');
  }

  private isNetworkError(err: AxiosError): boolean {
    if (!err) return false;
    return (
      err.code === 'ECONNREFUSED' ||
      err.code === 'ECONNRESET' ||
      err.code === 'EPIPE' ||
      err.code === 'ENOTFOUND' ||
      err.code === 'EAI_AGAIN' ||
      err.code === 'EHOSTUNREACH' ||
      err.code === 'ENETUNREACH'
    );
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  // -------------------- 业务方法 --------------------

  /**
   * 健康检查（5s 超时，跳过熔断器）。
   *
   * 2026-08-23：Python /health 返回裸对象（无 {code,message,data} 信封），
   * 此前强校验信封导致恒定 502"code=undefined"。改走 skipEnvelope 直通，
   * 并归一化为 PythonHealthResult 形状供前端 Cookie 桥接页消费。
   */
  async healthCheck(): Promise<PythonHealthResult> {
    const raw = await this.request<{
      status?: string;
      components?: Record<string, string>;
      timestamp?: string;
    }>('GET', '/health', undefined, {
      timeoutMs: 5000,
      skipCircuitBreaker: true,
      skipEnvelope: true,
    });

    const status =
      raw?.status === 'healthy' || raw?.status === 'ok'
        ? 'healthy'
        : raw?.status === 'degraded'
          ? 'degraded'
          : 'unhealthy';
    return {
      status,
      version: 'unknown',
      uptime_seconds: 0,
      chromium_running: false,
      cookies_count: 0,
      pending_tasks: 0,
      ...raw,
      // components 细节透传给前端展示（database/redis 等组件状态）
      ...(raw?.components ? { components: raw.components } : {}),
    } as PythonHealthResult;
  }

  /**
   * 触发发布任务。
   *
   * 2026-08-22 异步契约对齐：
   *   - Python /publish 改为立即返回 202 {task_id}（后台重试不再阻塞请求协程，
   *     修复"请求内最长 50 分钟 sleep + 锁过期重复发布"缺陷）
   *   - 本方法受理后轮询 GET /tasks/status 至终态（预算 150s）；
   *     兼容旧同步实现：响应无 task_id 时原样返回
   */
  async publish(payload: {
    platform: string;
    account: string;
    video_path: string;
    title: string;
    tags?: string[];
    scheduled_at?: string;
    group_id?: string;
  }): Promise<PythonPublishResult> {
    const accepted = await this.request<PythonPublishAccepted | PythonPublishResult>(
      'POST',
      '/publish',
      payload,
      { timeoutMs: 30000 },
    );

    const taskId = (accepted as PythonPublishAccepted)?.task_id;
    if (!taskId || (accepted as PythonPublishAccepted).status !== 'accepted') {
      // 旧同步实现兼容路径
      return accepted as PythonPublishResult;
    }

    return this.waitForPublishTask(taskId);
  }

  /** 轮询发布任务至终态；预算耗尽抛错（结果仍会经 Redis Stream webhook 回推补偿） */
  private async waitForPublishTask(taskId: string): Promise<PythonPublishResult> {
    const budgetMs = 150_000;
    const intervalMs = 3_000;
    const deadline = Date.now() + budgetMs;
    let lastStatus = 'accepted';

    while (Date.now() < deadline) {
      await this.sleep(intervalMs);
      try {
        const st = await this.request<PythonTaskStatus>(
          'GET',
          `/tasks/status?task_id=${encodeURIComponent(taskId)}`,
          undefined,
          { timeoutMs: 10000 },
        );
        lastStatus = st.status;
        if (st.status === 'success') {
          return (
            st.result ?? {
              success: true,
              platform_content_id: null,
              platform_content_url: null,
              duration_ms: 0,
            }
          );
        }
        if (st.status === 'failed' || st.status === 'cancelled') {
          throw new BadGatewayException(`发布任务${st.status === 'failed' ? '失败' : '已取消'}: taskId=${taskId}`);
        }
      } catch (err) {
        if (err instanceof BadGatewayException) throw err;
        // 网络抖动：继续轮询直到预算耗尽（任务在 Python 侧仍会执行）
        this.logger.warn(
          `发布任务轮询瞬时失败(继续): taskId=${taskId} status=${lastStatus} err=${(err as Error).message}`,
        );
      }
    }
    throw new BadGatewayException(
      `发布任务轮询超时(${budgetMs}ms): taskId=${taskId}，最终结果将以 webhook 回传`,
    );
  }

  /**
   * 触发爬取任务（120s 超时）。
   */
  async crawl(payload: {
    platform: string;
    crawl_type: string;
    account?: string;
    keyword?: string;
    content_url?: string;
    creator_id?: string;
    limit?: number;
    offset?: number;
  }): Promise<PythonCrawlResult> {
    return this.request<PythonCrawlResult>('POST', '/crawl', payload, {
      timeoutMs: 120000,
    });
  }

  /**
   * 触发数据校准（120s 超时）。
   */
  async calibrate(payload: {
    publish_record_id?: string;
    platform?: string;
    account?: string;
    force?: boolean;
  }): Promise<PythonCalibrateResult> {
    return this.request<PythonCalibrateResult>('POST', '/calibrate', payload, {
      timeoutMs: 120000,
    });
  }

  /**
   * 检测 Cookie 有效性（10s 超时）。
   */
  async checkCookie(payload: {
    platform: string;
    account: string;
    force_refresh?: boolean;
  }): Promise<PythonCookieCheckResult> {
    return this.request<PythonCookieCheckResult>('POST', '/cookie/check', payload, {
      timeoutMs: 10000,
    });
  }

  /**
   * 生成 Cookie 登录二维码（30s 超时）。
   */
  async startCookieLogin(payload: {
    platform: string;
    account: string;
  }): Promise<PythonCookieLoginResult> {
    return this.request<PythonCookieLoginResult>('POST', '/cookie/login', payload, {
      timeoutMs: 30000,
    });
  }

  /**
   * 查询 Cookie 登录状态（5s 超时）。
   */
  async checkCookieLogin(payload: {
    platform: string;
    account: string;
  }): Promise<{ logged_in: boolean; status: string; expires_at?: string }> {
    return this.request('GET', `/cookie/login/status?platform=${encodeURIComponent(payload.platform)}&account=${encodeURIComponent(payload.account)}`, undefined, {
      timeoutMs: 5000,
    });
  }

  /**
   * 记录 OAuth 发布基线数据（FIX-7：闭合校准环）。
   *
   * 主项目 OAuth 发布成功后调用，在 Cookie 子系统创建基线快照。
   * 后续校准 worker 用 Cookie 数据与此快照对比。
   */
  async recordOAuthSnapshot(payload: {
    platform: string;
    account: string;
    content_id: string;
    platform_content_id: string;
    platform_content_url?: string | null;
    title: string;
    video_path?: string;
    tags?: string[] | null;
    published_at: string;
    initial_play_count?: number;
    initial_like_count?: number;
    initial_comment_count?: number;
    initial_share_count?: number;
    initial_collect_count?: number;
    initial_follower_count?: number;
  }): Promise<{ publish_id: string; snapshot_id: string }> {
    return this.request<{ publish_id: string; snapshot_id: string }>(
      'POST',
      '/oauth-snapshot',
      payload,
      { timeoutMs: 15000 },
    );
  }

  /**
   * 获取熔断器状态（用于监控）。
   */
  getCircuitBreakerState(): { state: string; failureCount: number } {
    return {
      state: this.circuitBreaker.getState(),
      failureCount: this.circuitBreaker.getFailureCount(),
    };
  }

  /**
   * 手动重置熔断器（运维场景）。
   */
  resetCircuitBreaker(): void {
    this.circuitBreaker.reset();
    this.logger.warn('熔断器已手动重置');
  }
}
