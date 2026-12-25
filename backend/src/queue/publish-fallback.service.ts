/**
 * PublishFallbackService — 发布通道兜底链接入统一兜底矩阵（deep-harden-fallback-matrix Task 3.2）
 *
 * 职责（链 A）：
 *   1. 注册 PUBLISH_CHANNEL 层声明式策略（通道名对齐 fallback-strategy.types.ts 头部约定）：
 *        oauth_api → cookie_bridge → python_spawn → republish_queue
 *   2. 提供 executePublishWithFallback：发布执行统一走 FallbackMatrixService.executeWithFallback
 *      - oauth_api      主链路：PublisherFactory 平台 OAuth API 发布（douyin/xiaohongshu 等 OAuth 支持平台）
 *      - cookie_bridge  兜底 1：TaskDispatcherService.dispatchPublishTask(forceSource='cookie')
 *                        （复用既有 Cookie 桥接降级通道，内部含 HTTP→spawn 判定，见 PYTHON_BRIDGE 层）
 *      - python_spawn   兜底 2：SpawnRunnerService.runPublish Python CLI 直发（复用既有 spawn-runner）
 *      - republish_queue 兜底 3：入 publish-retry 队列（BullMQ 指数退避），由 PublishRetryProcessor 异步重试
 *   3. 全链失败返回 success=false + FallbackChainError（含各通道失败明细），
 *      调用方（PublishProcessor / PublishRetryProcessor）必须据此将发布记录置为 failed + 原因，禁止假成功。
 *
 * 防循环：重发队列消费侧重试时传 { allowQueueFallback: false }，
 * 兜底执行函数少于策略声明时矩阵自动 skip 余步（骨架语义），重试链不会再入队。
 *
 * 策略参数（ConfigService 可配置，禁止隐式散落）：
 *   PUBLISH_FALLBACK_FAILURE_THRESHOLD    默认 3（次连续失败进 OPEN）
 *   PUBLISH_FALLBACK_COOLDOWN_SECONDS     默认 300（冷却期主链路 0 调用）
 *   PUBLISH_FALLBACK_MAX_RETRIES          默认 0（通道内重试；外层 BullMQ 已有退避重试）
 *   PUBLISH_FALLBACK_HALF_OPEN_PROBE_SECONDS 默认 60（半开探测限频）
 *
 * 事件可观测：降级/恢复/全链失败由矩阵自动落 fallback_events（含 resourceId=发布记录 ID）。
 *
 * 信息时效：截至 2026-08-14
 */
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import {
  FallbackMatrixService,
  FallbackOutcome,
} from '../common/fallback/fallback-matrix.service';
import { FallbackLayer } from '../common/fallback/fallback-strategy.types';
import { PublisherFactory } from '../modules/matrix/publishers/publisher.factory';
import { TaskDispatcherService } from '../modules/cookie-bridge/services/task-dispatcher.service';
import { SpawnRunnerService } from '../modules/cookie-bridge/services/spawn-runner.service';
import { PUBLISH_RETRY_QUEUE } from './queue-names';

/** 发布兜底执行入参（content/account 透传平台 publisher，字段同 PublishProcessor 现状） */
export interface PublishFallbackParams {
  recordId: string;
  contentId: string;
  platform: string;
  accountId: string;
  userId: string;
  content: Record<string, unknown>;
  account: Record<string, unknown>;
}

/** 兜底链成功承接后的统一业务结果 */
export interface PublishFallbackValue {
  /** published=已发布；under_review=平台审核中；queued=由重发队列异步承接（非最终成功） */
  status: 'published' | 'under_review' | 'queued';
  postId?: string;
  postUrl?: string;
  /** 最终承接通道（与矩阵通道名一致） */
  publishSource: 'oauth_api' | 'cookie_bridge' | 'python_spawn' | 'republish_queue';
  message?: string;
}

/** Cookie 桥接/spawn 通道所需的内容字段视图 */
interface ContentView {
  title?: string;
  body?: string;
  hashtags?: string[];
  videoPath?: string;
}

/** Cookie 桥接/spawn 通道所需的账号字段视图 */
interface AccountView {
  platformUsername?: string;
  displayName?: string;
}

@Injectable()
export class PublishFallbackService implements OnModuleInit {
  private readonly logger = new Logger(PublishFallbackService.name);

  constructor(
    private readonly fallbackMatrix: FallbackMatrixService,
    private readonly publisherFactory: PublisherFactory,
    private readonly taskDispatcher: TaskDispatcherService,
    private readonly spawnRunner: SpawnRunnerService,
    private readonly configService: ConfigService,
    @InjectQueue(PUBLISH_RETRY_QUEUE) private readonly publishRetryQueue: Queue,
  ) {}

  onModuleInit(): void {
    this.fallbackMatrix.registerLayer({
      layer: FallbackLayer.PUBLISH_CHANNEL,
      primary: {
        channel: 'oauth_api',
        executor: 'PublisherFactory',
        degradeCondition: '平台 OAuth API 发布失败（网络错误/授权失效/平台限流）',
      },
      fallbacks: [
        {
          channel: 'cookie_bridge',
          executor: 'TaskDispatcherService',
          degradeCondition: 'OAuth 发布失败或该平台 OAuth 不支持，降级 Cookie 自动化通道',
        },
        {
          channel: 'python_spawn',
          executor: 'SpawnRunnerService',
          degradeCondition: 'Cookie 桥接通道（HTTP+spawn）均失败，Python CLI 子进程直发',
        },
        {
          channel: 'republish_queue',
          executor: 'PublishRetryProcessor',
          degradeCondition: '全部同步通道失败，入 publish-retry 队列指数退避异步重试',
        },
      ],
      policy: {
        failureThreshold: this.configService.get<number>('PUBLISH_FALLBACK_FAILURE_THRESHOLD', 3),
        cooldownSeconds: this.configService.get<number>('PUBLISH_FALLBACK_COOLDOWN_SECONDS', 300),
        maxRetries: this.configService.get<number>('PUBLISH_FALLBACK_MAX_RETRIES', 0),
        halfOpenProbeSeconds: this.configService.get<number>(
          'PUBLISH_FALLBACK_HALF_OPEN_PROBE_SECONDS',
          60,
        ),
      },
    });
    this.logger.log('PUBLISH_CHANNEL 兜底链已注册: oauth_api → cookie_bridge → python_spawn → republish_queue');
  }

  /**
   * 发布执行统一入口：主链路 OAuth API + 三层兜底。
   *
   * @param options.allowQueueFallback 重发队列消费侧重试时必须传 false（防入队循环）。
   * @returns FallbackOutcome：success=false 表示全链失败（outcome.error 为各通道明细聚合），
   *          调用方必须将发布记录置为 failed + errorMessage，禁止假成功。
   */
  async executePublishWithFallback(
    params: PublishFallbackParams,
    options: { allowQueueFallback?: boolean } = {},
  ): Promise<FallbackOutcome<PublishFallbackValue>> {
    const fallbacks: Array<() => Promise<PublishFallbackValue>> = [
      () => this.publishViaCookieBridge(params),
      () => this.publishViaPythonSpawn(params),
    ];
    if (options.allowQueueFallback !== false) {
      fallbacks.push(() => this.enqueueRepublish(params));
    }

    return this.fallbackMatrix.executeWithFallback(
      FallbackLayer.PUBLISH_CHANNEL,
      () => this.publishViaOAuth(params),
      fallbacks,
      { resourceId: params.recordId, traceId: params.recordId },
    );
  }

  /** 主链路：平台 OAuth API 发布（PublisherFactory，行为与改造前 PublishProcessor 一致） */
  private async publishViaOAuth(params: PublishFallbackParams): Promise<PublishFallbackValue> {
    const publisher = this.publisherFactory.getPublisher(params.platform);
    const result = await publisher.publish(params.content, params.account);
    const postId = (result.postId as string) ?? '';
    if (!postId) {
      // 平台返回但无 postId 视为失败（防假成功），交由矩阵降级
      throw new Error(`OAuth 发布返回缺少 postId: ${JSON.stringify(result).slice(0, 200)}`);
    }
    const rawStatus = (result.status as string) ?? 'published';
    return {
      status: rawStatus === 'under_review' ? 'under_review' : 'published',
      postId,
      postUrl: (result.postUrl as string) ?? '',
      publishSource: 'oauth_api',
    };
  }

  /** 兜底 1：Cookie 桥接降级通道（复用 TaskDispatcherService，forceSource='cookie'） */
  private async publishViaCookieBridge(params: PublishFallbackParams): Promise<PublishFallbackValue> {
    const contentView = params.content as ContentView;
    const accountView = params.account as AccountView;
    const videoPath = this.resolveVideoPath(params);
    this.assertVideoPublishable(videoPath);

    const dispatchResult = await this.taskDispatcher.dispatchPublishTask({
      platform: params.platform as 'douyin' | 'xiaohongshu' | 'wechat_channel',
      account: accountView.platformUsername || accountView.displayName || params.accountId,
      videoPath,
      title: contentView.title ?? '',
      tags: contentView.hashtags,
      contentId: params.contentId,
      platformAccountId: params.accountId,
      forceSource: 'cookie',
    });

    // dispatchPublishTask 失败不抛错（内部 catch 返回结果），必须显式判定防假成功
    if (!dispatchResult.success || !dispatchResult.data?.success) {
      throw new Error(
        `Cookie 桥接发布失败: ${dispatchResult.error ?? dispatchResult.data?.error_message ?? 'unknown'}`,
      );
    }
    return {
      status: 'published',
      postId: dispatchResult.data.platform_content_id ?? '',
      postUrl: dispatchResult.data.platform_content_url ?? '',
      publishSource: 'cookie_bridge',
      message: 'OAuth 主链路失败，由 Cookie 桥接通道承接',
    };
  }

  /** 兜底 2：Python spawn 直发（复用 SpawnRunnerService.runPublish） */
  private async publishViaPythonSpawn(params: PublishFallbackParams): Promise<PublishFallbackValue> {
    const contentView = params.content as ContentView;
    const accountView = params.account as AccountView;
    const videoPath = this.resolveVideoPath(params);
    this.assertVideoPublishable(videoPath);

    const spawnResult = await this.spawnRunner.runPublish({
      platform: params.platform,
      account: accountView.platformUsername || accountView.displayName || params.accountId,
      file: videoPath,
      title: contentView.title ?? '',
      tags: contentView.hashtags,
      taskId: params.recordId,
    });
    if (!spawnResult.success) {
      throw new Error(`Python spawn 直发失败: ${spawnResult.error ?? 'unknown'}`);
    }
    const parsed = (spawnResult.parsedData ?? {}) as {
      platform_content_id?: string;
      platform_content_url?: string;
    };
    if (!parsed.platform_content_id) {
      throw new Error('Python spawn 直发成功但未返回 platform_content_id（按失败处理，防假成功）');
    }
    return {
      status: 'published',
      postId: parsed.platform_content_id,
      postUrl: parsed.platform_content_url ?? '',
      publishSource: 'python_spawn',
      message: 'OAuth 与 Cookie 桥接均失败，由 Python spawn 直发承接',
    };
  }

  /** 兜底 3：入重发队列（BullMQ 指数退避异步重试；入队成功即承接，最终结果由消费侧落库） */
  private async enqueueRepublish(params: PublishFallbackParams): Promise<PublishFallbackValue> {
    // jobId 按 recordId 去重（防同一记录并发重复入队导致重复发布）；
    // 但去重必须显式校验在途状态，防止首个任务已终结后被静默忽略造成"假承接"
    const jobId = `publish-retry-${params.recordId}`;
    const existing = await this.publishRetryQueue.getJob(jobId);
    if (existing) {
      const state = await existing.getState();
      if (state === 'completed' || state === 'failed') {
        // 该记录的重发周期已终结（成功或退避耗尽），不得宣称再次承接
        throw new Error(
          `重发队列任务 ${jobId} 已终结（state=${state}），拒绝重复入队假承接`,
        );
      }
      // 在途（waiting/delayed/active）：已排队，幂等承接
      return {
        status: 'queued',
        publishSource: 'republish_queue',
        message: '该记录的重发任务已在队列中（在途去重）',
      };
    }
    await this.publishRetryQueue.add(
      'publish-retry',
      {
        recordId: params.recordId,
        contentId: params.contentId,
        platform: params.platform,
        accountId: params.accountId,
        userId: params.userId,
      },
      {
        attempts: 3,
        backoff: { type: 'exponential', delay: 10_000 },
        jobId,
      },
    );
    return {
      status: 'queued',
      publishSource: 'republish_queue',
      message: '全部同步发布通道失败，已入重发队列等待指数退避重试',
    };
  }

  /** Cookie/spawn 视频通道的视频路径解析（对齐 PublishProcessor 现状字段） */
  private resolveVideoPath(params: PublishFallbackParams): string {
    const contentView = params.content as ContentView & { videoUrl?: string };
    return contentView.videoPath ?? contentView.videoUrl ?? '';
  }

  private assertVideoPublishable(videoPath: string): void {
    if (!videoPath) {
      throw new Error('Cookie/spawn 通道为视频发布通道，内容缺少 videoPath/videoUrl，无法降级');
    }
  }
}
