import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { HttpClientService } from './http-client.service';
import { SpawnRunnerService } from './spawn-runner.service';
import { FallbackStrategyService } from './fallback-strategy.service';
import { PythonBridgeFallbackService } from './python-bridge-fallback.service';
import { PublishRecordEntity } from '../entities/publish-record.entity';
import { CookieRecordEntity } from '../entities/cookie-record.entity';
import { CookieEventEntity } from '../entities/cookie-event.entity';
import type {
  BridgeTask,
  BridgeTaskResult,
  BridgeChannel,
} from '../interfaces/bridge-task.interface';
import type {
  PythonPublishResult,
  PythonCrawlResult,
  PythonCalibrateResult,
  PythonCookieCheckResult,
  PythonCookieLoginResult,
  PythonHealthResult,
} from '../interfaces/python-response.interface';

/**
 * Cookie 桥接层任务分发器（主入口服务）。
 *
 * 设计意图：
 *   - 作为 NestJS 端调用 Python 子系统的统一入口
 *   - 自动选择通信通道：HTTP（主） / Spawn（备用）
 *   - 集成 FallbackStrategyService 实现 OAuth 失败 → Cookie 降级
 *   - 持久化发布记录，便于事后审计与数据校准
 *   - 所有任务带 taskId 全链路追踪
 *
 * 通道选择策略：
 *   - HTTP 优先：高频短任务（发布/校准/Cookie 检测/爬取）
 *   - Spawn 备用：HTTP 熔断中 / 批量长任务（全量 Cookie 登录）
 *   - 调用方可强制指定通道
 *
 * 信息时效: 截至 2026-07-27
 */
@Injectable()
export class TaskDispatcherService {
  private readonly logger = new Logger(TaskDispatcherService.name);

  constructor(
    private readonly httpClient: HttpClientService,
    private readonly spawnRunner: SpawnRunnerService,
    private readonly fallbackStrategy: FallbackStrategyService,
    private readonly pythonBridgeFallback: PythonBridgeFallbackService,
    @InjectRepository(PublishRecordEntity)
    private readonly publishRepo: Repository<PublishRecordEntity>,
    @InjectRepository(CookieRecordEntity)
    private readonly cookieRepo: Repository<CookieRecordEntity>,
    @InjectRepository(CookieEventEntity)
    private readonly eventRepo: Repository<CookieEventEntity>,
  ) {}

  /**
   * 触发发布任务（核心入口）。
   *
   * 决策流程：
   *   1. 检查 OAuth 能力边界 → OAuth 不支持则直接走 Cookie
   *   2. 用户强制指定 source → 按指定执行
   *   3. 否则按 OAuth 优先 + 智能降级
   *
   * 同步等待发布结果（最长 180s），适用于前端手动触发或 API 直接调用。
   */
  async dispatchPublishTask(params: {
    platform: 'douyin' | 'xiaohongshu' | 'wechat_channel';
    account: string;
    videoPath: string;
    title: string;
    tags?: string[];
    scheduledAt?: string;
    groupId?: string;
    contentId?: string;
    platformAccountId?: string;
    forceSource?: 'oauth' | 'cookie' | 'cookie_only';
    channel?: BridgeChannel;
  }): Promise<BridgeTaskResult<PythonPublishResult>> {
    const taskId = randomUUID();
    const startTime = Date.now();

    // 1. 持久化发布记录
    const record = this.publishRepo.create({
      taskId,
      platform: params.platform,
      accountName: params.account,
      platformAccountId: params.platformAccountId ?? null,
      contentId: params.contentId ?? null,
      videoPath: params.videoPath,
      title: params.title,
      tags: params.tags ?? null,
      scheduledAt: params.scheduledAt ? new Date(params.scheduledAt) : null,
      groupId: params.groupId ?? null,
      status: 'pending',
      publishSource: 'oauth',
    });
    await this.publishRepo.save(record);

    // 2. 决定发布来源
    let publishSource: 'oauth' | 'cookie' | 'cookie_only';

    if (params.forceSource) {
      publishSource = params.forceSource;
    } else if (this.fallbackStrategy.shouldUseCookieDirectly(params.platform, 'publish')) {
      // OAuth 不支持该平台发布（如视频号），直接走 Cookie
      publishSource = 'cookie_only';
    } else {
      publishSource = 'oauth';
    }

    // 3. 执行发布
    try {
      let result: PythonPublishResult;

      if (publishSource === 'oauth') {
        // OAuth 发布（由主项目 publish 模块负责，此处不直接调用）
        // 实际场景：本服务作为 OAuth 失败后的降级入口，OAuth 发布由 publish 模块自行处理
        // 此处仅记录发布记录，实际 OAuth 发布调用由 publish 模块触发
        throw new BadRequestException(
          'OAuth 发布应由 publish 模块直接调用，本接口仅用于 Cookie 降级发布',
        );
      } else {
        // Cookie 发布
        result = await this._executeCookiePublish(taskId, params, publishSource);
      }

      // 4. 更新发布记录
      await this.publishRepo.update(
        { taskId },
        {
          status: result.success ? 'success' : 'failed',
          publishSource,
          platformContentId: result.platform_content_id,
          platformContentUrl: result.platform_content_url,
          durationMs: result.duration_ms,
          publishedAt: result.success ? new Date() : null,
          errorMessage: result.error_message ?? null,
          cookieResult: {
            success: result.success,
            platformContentId: result.platform_content_id ?? undefined,
            error: result.error_message,
            durationMs: result.duration_ms,
          },
        },
      );

      return {
        taskId,
        taskType: 'publish',
        status: result.success ? 'success' : 'failed',
        success: result.success,
        data: result,
        error: result.error_message,
        durationMs: Date.now() - startTime,
        channel: params.channel ?? 'http',
      };
    } catch (err) {
      const error = (err as Error).message;
      await this.publishRepo.update(
        { taskId },
        {
          status: 'failed',
          errorMessage: error,
        },
      );

      return {
        taskId,
        taskType: 'publish',
        status: 'failed',
        success: false,
        error,
        durationMs: Date.now() - startTime,
        channel: params.channel ?? 'http',
      };
    }
  }

  /**
   * 通过 Cookie 子系统执行发布。
   *
   * Task 3.2 改造：channel 未强制指定时，"HTTP 失败 → spawn"判定统一走
   * PYTHON_BRIDGE 兜底矩阵（PythonBridgeFallbackService.executeBridgeCall）：
   *   - HTTP 通道正常返回（含业务失败）不触发降级（spawn 用同一凭据同样会业务失败）
   *   - HTTP 通道故障（网络错误/超时/熔断）由矩阵依策略降级 spawn
   *   - 矩阵熔断打开期 HTTP 0 次调用直走 spawn；半开探测恢复后回到 HTTP
   * 显式指定 channel 时保留原直调语义（不降级）。
   */
  private async _executeCookiePublish(
    taskId: string,
    params: {
      platform: 'douyin' | 'xiaohongshu' | 'wechat_channel';
      account: string;
      videoPath: string;
      title: string;
      tags?: string[];
      scheduledAt?: string;
      groupId?: string;
      channel?: BridgeChannel;
    },
    publishSource: 'cookie' | 'cookie_only',
  ): Promise<PythonPublishResult> {
    // 记录发布开始事件
    await this._recordEvent({
      taskId,
      platform: params.platform,
      account: params.account,
      eventType: 'publish_started',
      severity: 'info',
      title: `Cookie 发布开始 (${publishSource})`,
      detail: `账号=${params.account} 标题=${params.title}`,
    });

    if (params.channel === 'http') {
      // 显式强制 HTTP：直调不降级（原语义保留）
      try {
        const result = await this.httpClient.publish({
          platform: params.platform,
          account: params.account,
          video_path: params.videoPath,
          title: params.title,
          tags: params.tags,
          scheduled_at: params.scheduledAt,
          group_id: params.groupId,
        });
        await this._recordPublishResultEvent(taskId, params, result);
        return result;
      } catch (err) {
        this.logger.warn(
          `HTTP 发布失败（channel 强制 http，不降级）: task=${taskId} error=${(err as Error).message}`,
        );
        throw err;
      }
    }
    if (params.channel === 'spawn') {
      // 显式强制 spawn
      return this._executeCookiePublishViaSpawn(taskId, params);
    }

    // 自动通道：HTTP 主链路 + PYTHON_BRIDGE 矩阵管控降级
    const outcome = await this.pythonBridgeFallback.executeBridgeCall(
      taskId,
      async () => {
        const result = await this.httpClient.publish({
          platform: params.platform,
          account: params.account,
          video_path: params.videoPath,
          title: params.title,
          tags: params.tags,
          scheduled_at: params.scheduledAt,
          group_id: params.groupId,
        });
        await this._recordPublishResultEvent(taskId, params, result);
        return result;
      },
      async () => {
        const spawnResult = await this._executeCookiePublishViaSpawn(taskId, params);
        if (!spawnResult.success) {
          // 业务失败显式 throw：矩阵记录 spawn 通道失败明细（防通道级假成功）
          throw new Error(`spawn 发布失败: ${spawnResult.error_message ?? 'unknown'}`);
        }
        return spawnResult;
      },
    );

    if (outcome.success && outcome.value) {
      return outcome.value;
    }
    throw new Error(
      `Python 双通道（http_api/spawn）均失败: ${outcome.error?.message ?? 'unknown'}`,
    );
  }

  /** 记录 HTTP 通道发布结果事件（成功/业务失败均记录） */
  private async _recordPublishResultEvent(
    taskId: string,
    params: {
      platform: 'douyin' | 'xiaohongshu' | 'wechat_channel';
      account: string;
    },
    result: PythonPublishResult,
  ): Promise<void> {
    await this._recordEvent({
      taskId,
      platform: params.platform,
      account: params.account,
      eventType: result.success ? 'publish_success' : 'publish_failed',
      severity: result.success ? 'info' : 'error',
      title: result.success ? 'Cookie 发布成功' : 'Cookie 发布失败',
      detail: result.error_message ?? `platform_content_id=${result.platform_content_id}`,
    });
  }

  /**
   * 通过 spawn 通道执行 Cookie 发布。
   */
  private async _executeCookiePublishViaSpawn(
    taskId: string,
    params: {
      platform: 'douyin' | 'xiaohongshu' | 'wechat_channel';
      account: string;
      videoPath: string;
      title: string;
      tags?: string[];
      scheduledAt?: string;
      groupId?: string;
    },
  ): Promise<PythonPublishResult> {
    const spawnResult = await this.spawnRunner.runPublish({
      platform: params.platform,
      account: params.account,
      file: params.videoPath,
      title: params.title,
      tags: params.tags,
      scheduledAt: params.scheduledAt,
      groupId: params.groupId,
      taskId,
    });

    const result: PythonPublishResult = {
      success: spawnResult.success,
      platform_content_id: spawnResult.parsedData
        ? ((spawnResult.parsedData as Record<string, unknown>).platform_content_id as string) ?? null
        : null,
      platform_content_url: spawnResult.parsedData
        ? ((spawnResult.parsedData as Record<string, unknown>).platform_content_url as string) ?? null
        : null,
      duration_ms: spawnResult.durationMs,
      error_message: spawnResult.error,
    };

    await this._recordEvent({
      taskId,
      platform: params.platform,
      account: params.account,
      eventType: result.success ? 'publish_success' : 'publish_failed',
      severity: result.success ? 'info' : 'error',
      title: result.success ? 'Cookie 发布成功（spawn）' : 'Cookie 发布失败（spawn）',
      detail: result.error_message ?? `platform_content_id=${result.platform_content_id}`,
    });

    return result;
  }

  /**
   * 触发爬取任务。
   */
  async dispatchCrawlTask(params: {
    platform: 'douyin' | 'xiaohongshu' | 'wechat_channel';
    crawlType: 'search' | 'detail' | 'creator' | 'comments';
    account?: string;
    keyword?: string;
    contentUrl?: string;
    creatorId?: string;
    limit?: number;
    offset?: number;
    channel?: BridgeChannel;
  }): Promise<BridgeTaskResult<PythonCrawlResult>> {
    const taskId = randomUUID();
    const startTime = Date.now();

    // 能力检查：OAuth 是否支持
    const operation = `crawl_${params.crawlType}` as const;
    const useCookie = this.fallbackStrategy.shouldUseCookieDirectly(params.platform, operation);

    if (!useCookie) {
      throw new BadRequestException(
        `${params.platform} 的 ${params.crawlType} 爬取由 OAuth 模块处理，不通过 Cookie 子系统`,
      );
    }

    try {
      const result = await this.httpClient.crawl({
        platform: params.platform,
        crawl_type: params.crawlType,
        account: params.account,
        keyword: params.keyword,
        content_url: params.contentUrl,
        creator_id: params.creatorId,
        limit: params.limit,
        offset: params.offset,
      });

      return {
        taskId,
        taskType: `crawl_${params.crawlType}` as BridgeTask['taskType'],
        status: result.success ? 'success' : 'failed',
        success: result.success,
        data: result,
        error: result.error_message,
        durationMs: Date.now() - startTime,
        channel: params.channel ?? 'http',
      };
    } catch (err) {
      return {
        taskId,
        taskType: `crawl_${params.crawlType}` as BridgeTask['taskType'],
        status: 'failed',
        success: false,
        error: (err as Error).message,
        durationMs: Date.now() - startTime,
        channel: params.channel ?? 'http',
      };
    }
  }

  /**
   * 触发数据校准任务。
   */
  async dispatchCalibrateTask(params: {
    publishRecordId?: string;
    platform?: 'douyin' | 'xiaohongshu' | 'wechat_channel';
    account?: string;
    force?: boolean;
    channel?: BridgeChannel;
  }): Promise<BridgeTaskResult<PythonCalibrateResult>> {
    const taskId = randomUUID();
    const startTime = Date.now();

    try {
      const result = await this.httpClient.calibrate({
        publish_record_id: params.publishRecordId,
        platform: params.platform,
        account: params.account,
        force: params.force,
      });

      return {
        taskId,
        taskType: 'calibrate',
        status: result.success ? 'success' : 'failed',
        success: result.success,
        data: result,
        error: result.error_message,
        durationMs: Date.now() - startTime,
        channel: params.channel ?? 'http',
      };
    } catch (err) {
      return {
        taskId,
        taskType: 'calibrate',
        status: 'failed',
        success: false,
        error: (err as Error).message,
        durationMs: Date.now() - startTime,
        channel: params.channel ?? 'http',
      };
    }
  }

  /**
   * 检测 Cookie 有效性。
   */
  async checkCookie(params: {
    platform: 'douyin' | 'xiaohongshu' | 'wechat_channel';
    account: string;
    forceRefresh?: boolean;
  }): Promise<PythonCookieCheckResult> {
    return this.httpClient.checkCookie({
      platform: params.platform,
      account: params.account,
      force_refresh: params.forceRefresh,
    });
  }

  /**
   * 启动 Cookie 扫码登录。
   */
  async startCookieLogin(params: {
    platform: 'douyin' | 'xiaohongshu' | 'wechat_channel';
    account: string;
  }): Promise<PythonCookieLoginResult> {
    return this.httpClient.startCookieLogin({
      platform: params.platform,
      account: params.account,
    });
  }

  /**
   * 查询 Cookie 登录状态。
   */
  async checkCookieLogin(params: {
    platform: 'douyin' | 'xiaohongshu' | 'wechat_channel';
    account: string;
  }): Promise<{ logged_in: boolean; status: string; expires_at?: string }> {
    return this.httpClient.checkCookieLogin(params);
  }

  /**
   * 健康检查（Python 子系统状态）。
   */
  async healthCheck(): Promise<PythonHealthResult> {
    return this.httpClient.healthCheck();
  }

  /**
   * 获取熔断器状态。
   */
  getCircuitBreakerState(): { state: string; failureCount: number } {
    return this.httpClient.getCircuitBreakerState();
  }

  /**
   * 获取 spawn 通道状态。
   */
  getSpawnRunnerState(): { runningCount: number } {
    return { runningCount: this.spawnRunner.getRunningCount() };
  }

  /**
   * 记录事件到 cookie_events 表。
   */
  private async _recordEvent(params: {
    taskId: string;
    platform: 'douyin' | 'xiaohongshu' | 'wechat_channel';
    account: string;
    eventType: CookieEventEntity['eventType'];
    severity: CookieEventEntity['severity'];
    title: string;
    detail: string;
  }): Promise<void> {
    try {
      const event = this.eventRepo.create({
        eventType: params.eventType,
        severity: params.severity,
        platform: params.platform,
        accountName: params.account,
        taskId: params.taskId,
        title: params.title,
        detail: params.detail,
        occurredAt: new Date(),
      });
      await this.eventRepo.save(event);
    } catch (err) {
      this.logger.error(`事件记录失败: ${(err as Error).message}`);
    }
  }
}
