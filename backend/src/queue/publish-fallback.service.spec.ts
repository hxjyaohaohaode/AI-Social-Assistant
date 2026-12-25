import { Repository } from 'typeorm';
import { FallbackEventEntity } from '../common/fallback/fallback-event.entity';
import {
  FallbackMatrixService,
  FallbackChainError,
} from '../common/fallback/fallback-matrix.service';
import { FallbackLayer } from '../common/fallback/fallback-strategy.types';
import { PublishFallbackService } from './publish-fallback.service';

/**
 * PublishFallbackService 单元测试（deep-harden-fallback-matrix Task 3.2）
 *
 * 故障注入场景（spec 验证要求）：
 *   a) OAuth 全失败 → 断言依序 cookie_bridge → python_spawn → 入队，事件链完整（通道名顺序）
 *   b) OAuth 失败 Cookie 桥接承接（degraded + triggered 事件）
 *   c) 冷却期主通道 0 次调用（达阈值进 OPEN 后直走兜底）
 *   d) 半开探测恢复（recovered 事件 + 回到 oauth 主链路）
 *   e) 防循环：allowQueueFallback=false 时 republish_queue 步 skip、queue.add 不调用
 *   f) 全链失败（含入队失败）明确 success=false + FallbackChainError + failed 事件（禁止假成功）
 *
 * 外部依赖全部 mock：PublisherFactory（OAuth 平台 API）/ TaskDispatcherService（Cookie 桥接）/
 * SpawnRunnerService（Python CLI）/ BullMQ Queue（重发队列）。
 * 真实平台发布无法本机验证，以故障注入 mock 逼近，标注"待生产实测"。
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

/** Cookie 桥接通道成功返回（BridgeTaskResult<PythonPublishResult> 形状） */
const cookieBridgeSuccess = {
  taskId: 'cb-task-1',
  taskType: 'publish',
  status: 'success',
  success: true,
  data: {
    success: true,
    platform_content_id: 'cookie-post-1',
    platform_content_url: 'https://example.com/cookie-post-1',
    duration_ms: 1200,
  },
  durationMs: 1300,
  channel: 'http' as const,
};

/** spawn 通道成功返回（SpawnRunnerService.runPublish 形状） */
const spawnSuccess = {
  success: true,
  exitCode: 0,
  stdout: '{"platform_content_id": "spawn-post-1", "platform_content_url": "https://example.com/spawn-1"}',
  stderr: '',
  durationMs: 800,
  parsedData: {
    platform_content_id: 'spawn-post-1',
    platform_content_url: 'https://example.com/spawn-1',
  },
};

function makeParams(): Parameters<PublishFallbackService['executePublishWithFallback']>[0] {
  return {
    recordId: 'rec-1',
    contentId: 'content-1',
    platform: 'douyin',
    accountId: 'acc-1',
    userId: 'user-1',
    content: {
      title: '测试视频',
      body: '正文',
      hashtags: ['#测试'],
      videoPath: '/data/videos/test.mp4',
    },
    account: { id: 'acc-1', platform: 'douyin', platformUsername: 'testuser', displayName: '测试账号' },
  };
}

describe('PublishFallbackService (Task 3.2 发布通道兜底链)', () => {
  let matrix: FallbackMatrixService;
  let eventRepo: EventRepoMock;
  let savedEvents: unknown[];
  let oauthPublish: jest.Mock;
  let dispatchPublishTask: jest.Mock;
  let spawnRunPublish: jest.Mock;
  let queueAdd: jest.Mock;
  let queueGetJob: jest.Mock;
  let service: PublishFallbackService;
  let dateNowSpy: jest.SpyInstance;

  const setNow = (seconds: number): void => {
    dateNowSpy.mockReturnValue(BASE_MS + seconds * 1000);
  };

  const buildService = (configValues: Record<string, number> = {}): PublishFallbackService => {
    const configGet = jest.fn((key: string, defaultValue: number | string) =>
      (key in configValues ? configValues[key] : defaultValue) as number,
    );
    const publisherFactory = {
      getPublisher: jest.fn(() => ({ publish: oauthPublish })),
    };
    const taskDispatcher = { dispatchPublishTask };
    const spawnRunner = { runPublish: spawnRunPublish };
    return new PublishFallbackService(
      matrix,
      publisherFactory as never,
      taskDispatcher as never,
      spawnRunner as never,
      { get: configGet } as never,
      { add: queueAdd, getJob: queueGetJob } as never,
    );
  };

  beforeEach(() => {
    ({ repo: eventRepo, savedEvents } = makeEventRepo());
    matrix = new FallbackMatrixService(eventRepo as unknown as Repository<FallbackEventEntity>);
    oauthPublish = jest.fn();
    dispatchPublishTask = jest.fn();
    spawnRunPublish = jest.fn();
    queueAdd = jest.fn(async () => ({ id: 'job-1' }));
    queueGetJob = jest.fn(async () => null);
    dateNowSpy = jest.spyOn(Date, 'now');
    setNow(0);
    service = buildService();
    service.onModuleInit();
  });

  afterEach(() => {
    dateNowSpy.mockRestore();
    jest.restoreAllMocks();
  });

  describe('策略注册（声明式，禁止隐式散落）', () => {
    it('onModuleInit 注册 PUBLISH_CHANNEL 层，主链路 oauth_api，兜底链通道名对齐骨架约定', () => {
      const snapshot = matrix.getLayerSnapshot(FallbackLayer.PUBLISH_CHANNEL);
      expect(snapshot).not.toBeNull();
      expect(snapshot?.state).toBe('CLOSED');
      expect(snapshot?.activeChannel).toBe('oauth_api');
    });

    it('策略参数从 ConfigService 读取（可配置化）', async () => {
      const custom = buildService({
        PUBLISH_FALLBACK_FAILURE_THRESHOLD: 5,
        PUBLISH_FALLBACK_COOLDOWN_SECONDS: 600,
      });
      custom.onModuleInit();
      oauthPublish.mockRejectedValue(new Error('oauth down'));
      dispatchPublishTask.mockResolvedValue(cookieBridgeSuccess);

      // 阈值 5：连败 4 次仍 CLOSED
      for (let i = 0; i < 4; i += 1) {
        await custom.executePublishWithFallback(makeParams());
      }
      expect(matrix.getLayerSnapshot(FallbackLayer.PUBLISH_CHANNEL)?.state).toBe('CLOSED');

      // 第 5 次失败达阈值 5 → OPEN
      await custom.executePublishWithFallback(makeParams());
      expect(matrix.getLayerSnapshot(FallbackLayer.PUBLISH_CHANNEL)?.state).toBe('OPEN');
    });
  });

  describe('主链路成功（不降级）', () => {
    it('OAuth 成功：channel=oauth_api，degraded=false，零兜底调用', async () => {
      oauthPublish.mockResolvedValue({ postId: 'dy-1', postUrl: 'https://douyin.com/1', status: 'published' });

      const outcome = await service.executePublishWithFallback(makeParams());

      expect(outcome.success).toBe(true);
      expect(outcome.channel).toBe('oauth_api');
      expect(outcome.degraded).toBe(false);
      expect(outcome.value).toEqual({
        status: 'published',
        postId: 'dy-1',
        postUrl: 'https://douyin.com/1',
        publishSource: 'oauth_api',
      });
      expect(dispatchPublishTask).not.toHaveBeenCalled();
      expect(spawnRunPublish).not.toHaveBeenCalled();
      expect(queueAdd).not.toHaveBeenCalled();
      expect(savedEvents).toHaveLength(0);
    });

    it('OAuth 返回无 postId 视为失败并降级（防假成功）', async () => {
      oauthPublish.mockResolvedValue({ status: 'published' });
      dispatchPublishTask.mockResolvedValue(cookieBridgeSuccess);

      const outcome = await service.executePublishWithFallback(makeParams());

      expect(outcome.channel).toBe('cookie_bridge');
      expect(outcome.value?.postId).toBe('cookie-post-1');
    });
  });

  describe('故障注入 a) OAuth 全失败 → 依序降级至重发队列', () => {
    it('通道尝试顺序 = oauth_api → cookie_bridge → python_spawn → republish_queue，事件链完整', async () => {
      oauthPublish.mockRejectedValue(new Error('ECONNREFUSED open.douyin.com'));
      dispatchPublishTask.mockResolvedValue({
        ...cookieBridgeSuccess,
        success: false,
        error: 'cookie 失效，扫码登录过期',
      });
      spawnRunPublish.mockResolvedValue({ success: false, error: '退出码 1: playwright 超时' });

      const outcome = await service.executePublishWithFallback(makeParams());

      // 队列承接成功：业务态 queued（非最终成功）
      expect(outcome.success).toBe(true);
      expect(outcome.channel).toBe('republish_queue');
      expect(outcome.degraded).toBe(true);
      expect(outcome.value?.status).toBe('queued');
      expect(outcome.value?.publishSource).toBe('republish_queue');

      // 触发顺序断言（核心：依序降级，通道名与骨架约定一致）
      expect(outcome.traces.map((t) => t.channel)).toEqual([
        'oauth_api',
        'cookie_bridge',
        'python_spawn',
        'republish_queue',
      ]);
      expect(outcome.traces[0].error).toContain('ECONNREFUSED');
      expect(outcome.traces[1].error).toContain('cookie 失效');
      expect(outcome.traces[2].error).toContain('playwright');

      // 入队参数：指数退避 + 防重复 jobId
      expect(queueAdd).toHaveBeenCalledTimes(1);
      const [jobName, jobData, jobOpts] = queueAdd.mock.calls[0];
      expect(jobName).toBe('publish-retry');
      expect(jobData).toMatchObject({ recordId: 'rec-1', contentId: 'content-1', platform: 'douyin' });
      expect(jobOpts).toMatchObject({
        attempts: 3,
        backoff: { type: 'exponential', delay: 10_000 },
        jobId: 'publish-retry-rec-1',
      });

      // 事件链：CLOSED 态由 republish_queue 承接 → triggered（fallbackChannel=republish_queue）
      expect(savedEvents).toHaveLength(1);
      const event = savedEvents[0] as { status: string; channel: string; fallbackChannel: string };
      expect(event.status).toBe('triggered');
      expect(event.channel).toBe('oauth_api');
      expect(event.fallbackChannel).toBe('republish_queue');
    });

    it('全链失败（含入队失败）：success=false + FallbackChainError + failed 事件（禁止假成功）', async () => {
      oauthPublish.mockRejectedValue(new Error('oauth down'));
      dispatchPublishTask.mockRejectedValue(new Error('bridge crashed'));
      spawnRunPublish.mockRejectedValue(new Error('spawn missing'));
      queueAdd.mockRejectedValue(new Error('Redis connection refused'));

      const outcome = await service.executePublishWithFallback(makeParams());

      expect(outcome.success).toBe(false);
      expect(outcome.channel).toBeNull();
      expect(outcome.error).toBeInstanceOf(FallbackChainError);
      expect(outcome.error?.message).toContain('oauth_api');
      expect(outcome.error?.message).toContain('cookie_bridge');
      expect(outcome.error?.message).toContain('python_spawn');
      expect(outcome.error?.message).toContain('republish_queue');

      const failed = savedEvents.find(
        (e) => (e as { status: string }).status === 'failed',
      ) as { status: string; layer: string } | undefined;
      expect(failed).toBeDefined();
      expect(failed?.layer).toBe('PUBLISH_CHANNEL');
    });
  });

  describe('故障注入 b) OAuth 失败 Cookie 桥接承接', () => {
    it('channel=cookie_bridge，degraded=true，triggered 事件记录降级', async () => {
      oauthPublish.mockRejectedValue(new Error('401 token expired'));
      dispatchPublishTask.mockResolvedValue(cookieBridgeSuccess);

      const outcome = await service.executePublishWithFallback(makeParams());

      expect(outcome.success).toBe(true);
      expect(outcome.channel).toBe('cookie_bridge');
      expect(outcome.degraded).toBe(true);
      expect(outcome.value).toMatchObject({
        status: 'published',
        postId: 'cookie-post-1',
        publishSource: 'cookie_bridge',
      });
      expect(spawnRunPublish).not.toHaveBeenCalled();
      expect(queueAdd).not.toHaveBeenCalled();

      const triggered = savedEvents.find(
        (e) => (e as { status: string }).status === 'triggered',
      ) as { fallbackChannel: string } | undefined;
      expect(triggered?.fallbackChannel).toBe('cookie_bridge');
    });

    it('cookie_bridge 失败 → python_spawn 承接（spawn 直发结果解析）', async () => {
      oauthPublish.mockRejectedValue(new Error('oauth down'));
      dispatchPublishTask.mockResolvedValue({
        ...cookieBridgeSuccess,
        success: false,
        error: 'cookie invalid',
      });
      spawnRunPublish.mockResolvedValue(spawnSuccess);

      const outcome = await service.executePublishWithFallback(makeParams());

      expect(outcome.channel).toBe('python_spawn');
      expect(outcome.value).toMatchObject({
        postId: 'spawn-post-1',
        publishSource: 'python_spawn',
      });
    });

    it('spawn 成功但未返回 platform_content_id 按失败处理（防假成功）', async () => {
      oauthPublish.mockRejectedValue(new Error('oauth down'));
      dispatchPublishTask.mockRejectedValue(new Error('bridge down'));
      spawnRunPublish.mockResolvedValue({ ...spawnSuccess, parsedData: {} });
      queueAdd.mockResolvedValue({ id: 'job-2' });

      const outcome = await service.executePublishWithFallback(makeParams());

      expect(outcome.channel).toBe('republish_queue');
      expect(outcome.traces[2].error).toContain('platform_content_id');
    });

    it('内容缺少视频路径时 cookie/spawn 通道显式失败（不可降级即失败，不静默）', async () => {
      oauthPublish.mockRejectedValue(new Error('oauth down'));
      const params = makeParams();
      delete (params.content as { videoPath?: string }).videoPath;
      queueAdd.mockResolvedValue({ id: 'job-3' });

      const outcome = await service.executePublishWithFallback(params);

      expect(dispatchPublishTask).not.toHaveBeenCalled();
      expect(spawnRunPublish).not.toHaveBeenCalled();
      expect(outcome.traces[1].error).toContain('videoPath');
      expect(outcome.traces[2].error).toContain('videoPath');
      expect(outcome.channel).toBe('republish_queue');
    });
  });

  describe('故障注入 d) 冷却期主通道 0 次调用（熔断口径）', () => {
    it('达阈值（3 次）进 OPEN，冷却期内 oauth 0 调用直走 cookie_bridge', async () => {
      oauthPublish.mockRejectedValue(new Error('oauth down'));
      dispatchPublishTask.mockResolvedValue(cookieBridgeSuccess);

      // 3 次失败达默认阈值 3
      for (let i = 0; i < 3; i += 1) {
        const r = await service.executePublishWithFallback(makeParams());
        expect(r.channel).toBe('cookie_bridge');
      }
      expect(oauthPublish).toHaveBeenCalledTimes(3);
      expect(matrix.getLayerSnapshot(FallbackLayer.PUBLISH_CHANNEL)?.state).toBe('OPEN');

      // 冷却期内（300s，当前 +100s）：主链路跳过
      setNow(100);
      const outcome = await service.executePublishWithFallback(makeParams());

      expect(oauthPublish).toHaveBeenCalledTimes(3); // 0 次新增调用
      expect(outcome.traces[0]).toMatchObject({ channel: 'oauth_api', skipped: true });
      expect(outcome.channel).toBe('cookie_bridge');
      const triggeredOpen = savedEvents.filter(
        (e) =>
          (e as { status: string; reason: string }).status === 'triggered' &&
          (e as { reason: string }).reason.includes('进入冷却'),
      ) as Array<{ reason: string }>;
      expect(triggeredOpen).toHaveLength(1);
    });

    it('冷却期满半开探测成功 → recovered 事件 + 回到 oauth 主链路', async () => {
      oauthPublish.mockRejectedValue(new Error('oauth down'));
      dispatchPublishTask.mockResolvedValue(cookieBridgeSuccess);
      for (let i = 0; i < 3; i += 1) {
        await service.executePublishWithFallback(makeParams());
      }

      // 冷却 300s 满 + 半开限频 60s → 本次调用即探测
      setNow(400);
      oauthPublish.mockResolvedValue({ postId: 'dy-recovered', postUrl: 'u', status: 'published' });
      const outcome = await service.executePublishWithFallback(makeParams());

      expect(outcome.channel).toBe('oauth_api');
      expect(outcome.degraded).toBe(false);
      const recovered = savedEvents.find(
        (e) => (e as { status: string }).status === 'recovered',
      ) as { status: string } | undefined;
      expect(recovered).toBeDefined();
      expect(matrix.getLayerSnapshot(FallbackLayer.PUBLISH_CHANNEL)?.state).toBe('CLOSED');
    });
  });

  describe('防循环（重发队列消费侧重试）', () => {
    it('allowQueueFallback=false：republish_queue 步 skip、queue.add 不调用、全链失败明确失败', async () => {
      oauthPublish.mockRejectedValue(new Error('oauth down'));
      dispatchPublishTask.mockRejectedValue(new Error('bridge down'));
      spawnRunPublish.mockRejectedValue(new Error('spawn down'));

      const outcome = await service.executePublishWithFallback(makeParams(), {
        allowQueueFallback: false,
      });

      expect(queueAdd).not.toHaveBeenCalled();
      expect(outcome.success).toBe(false);
      expect(outcome.traces.map((t) => t.channel)).toEqual([
        'oauth_api',
        'cookie_bridge',
        'python_spawn',
        'republish_queue',
      ]);
      expect(outcome.traces[3]).toMatchObject({ channel: 'republish_queue', skipped: true });
      expect(outcome.traces[3].error).toContain('执行器未接入');
    });
  });

  describe('重发队列 jobId 去重的假承接防线', () => {
    it('同记录已有在途（waiting）重发任务：幂等承接，不重复入队（防重复发布）', async () => {
      oauthPublish.mockRejectedValue(new Error('oauth down'));
      dispatchPublishTask.mockRejectedValue(new Error('bridge down'));
      spawnRunPublish.mockRejectedValue(new Error('spawn down'));
      queueGetJob.mockResolvedValue({ id: 'publish-retry-rec-1', getState: async () => 'waiting' });

      const outcome = await service.executePublishWithFallback(makeParams());

      expect(queueAdd).not.toHaveBeenCalled();
      expect(outcome.success).toBe(true);
      expect(outcome.channel).toBe('republish_queue');
      expect(outcome.value?.status).toBe('queued');
      expect(outcome.value?.message).toContain('在途去重');
    });

    it('同记录首个重发任务已终结（failed）：拒绝假承接 → 全链失败 + failed 事件', async () => {
      oauthPublish.mockRejectedValue(new Error('oauth down'));
      dispatchPublishTask.mockRejectedValue(new Error('bridge down'));
      spawnRunPublish.mockRejectedValue(new Error('spawn down'));
      queueGetJob.mockResolvedValue({ id: 'publish-retry-rec-1', getState: async () => 'failed' });

      const outcome = await service.executePublishWithFallback(makeParams());

      expect(queueAdd).not.toHaveBeenCalled();
      expect(outcome.success).toBe(false);
      expect(outcome.traces[3].error).toContain('已终结');
      const failed = savedEvents.find(
        (e) => (e as { status: string }).status === 'failed',
      ) as { status: string } | undefined;
      expect(failed).toBeDefined();
    });
  });
});
