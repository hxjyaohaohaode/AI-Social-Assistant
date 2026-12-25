import { Logger } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { EventStreamConsumerService } from './event-stream-consumer.service';
import { WebhookReceiverService } from './webhook-receiver.service';
import type { WebhookPayload } from '../interfaces/bridge-task.interface';

/**
 * EventStreamConsumerService 单元测试（Redis Stream 消费者，闭合 Python→NestJS 事件通道）
 *
 * 覆盖场景（mock redis 对象，零真实网络）：
 *   1. 正常消费 → handleWebhook 收到映射后 payload + XACK 调用断言 + getLag 估算
 *   2. kebab→snake 归一映射（crawl-completed → crawl_success）
 *   3. 未知类型降级：WARN + 原样透传入库 + 计数 + 仍然 ACK（不阻塞流）
 *   4. 失败重试上限 3 次：前 2 次不 ACK 留 PEL，第 3 次放弃 XACK + ERROR + abandoned 计数
 *   5. XAUTOCLAIM 重投路径：消费者崩溃遗留的孤儿消息被 claim 后成功处理并 ACK
 *   6. XGROUP BUSYGROUP 幂等（组已存在不报错、循环照常运行）
 *   7. Redis 不可用（读循环异常）：ERROR 日志 + 退避重试，进程不退出
 *   8. 优雅停机：stopping 标志 → await 在途批 → quit；停机后不再发起新读取
 *   9. 结构损坏消息：直接 ACK 丢弃（不无限重投）
 *
 * 信息时效：截至 2026-08-23
 */

const STREAM = 'cookie-auto:events:webhook';
const GROUP = 'nest-consumer';

/** 构造 XREADGROUP 响应片段（ioredis 实际返回：流数组 → 条目数组 → 扁平字段数组） */
const readBatch = (
  id: string,
  type: string,
  data: Record<string, unknown>,
): [string, [string, string[]][]][] => [
  [
    STREAM,
    [[id, ['type', type, 'data', JSON.stringify(data), 'timestamp', '1787500800']]],
  ],
];

interface RedisMock {
  xgroup: jest.Mock;
  xreadgroup: jest.Mock;
  xautoclaim: jest.Mock;
  xack: jest.Mock;
  xlen: jest.Mock;
  quit: jest.Mock;
  disconnect: jest.Mock;
  on: jest.Mock;
}

const makeRedisMock = (): RedisMock => ({
  xgroup: jest.fn(async () => 'OK'),
  xreadgroup: jest.fn(async () => null),
  xautoclaim: jest.fn(async () => ['0-0', []]),
  xack: jest.fn(async () => 1),
  xlen: jest.fn(async () => 0),
  quit: jest.fn(async () => 'OK'),
  disconnect: jest.fn(),
  on: jest.fn(),
});

const makeConfigMock = (): { get: jest.Mock } => ({
  get: jest.fn((_key: string, defaultValue?: unknown) => defaultValue),
});

const makeReceiverMock = (): { handleWebhook: jest.Mock } => ({
  handleWebhook: jest.fn(async () => ({ received: true, processed: true })),
});

/** 轮询等待异步循环推进（避免脆弱的固定 sleep） */
const waitFor = async (cond: () => boolean, timeoutMs = 2000): Promise<void> => {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timeout');
    await new Promise((r) => setTimeout(r, 5));
  }
};

describe('EventStreamConsumerService (Redis Stream 消费者)', () => {
  let redis: RedisMock;
  let receiver: { handleWebhook: jest.Mock };
  let config: { get: jest.Mock };
  let service: EventStreamConsumerService;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  const buildService = (): EventStreamConsumerService =>
    new EventStreamConsumerService(
      receiver as unknown as WebhookReceiverService,
      config as never,
      redis as never,
    );

  const loggerOf = (svc: EventStreamConsumerService): Logger =>
    (svc as unknown as { logger: Logger }).logger;

  beforeEach(() => {
    redis = makeRedisMock();
    receiver = makeReceiverMock();
    config = makeConfigMock();
    service = buildService();
    warnSpy = jest.spyOn(loggerOf(service), 'warn').mockImplementation(() => undefined);
    errorSpy = jest.spyOn(loggerOf(service), 'error').mockImplementation(() => undefined);
    jest.spyOn(loggerOf(service), 'log').mockImplementation(() => undefined);
    jest.spyOn(loggerOf(service), 'debug').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    await service.onModuleDestroy();
    jest.restoreAllMocks();
  });

  it('正常消费：publish_success → handleWebhook 收到映射 payload + XACK + getLag 估算', async () => {
    redis.xreadgroup
      .mockResolvedValueOnce(
        readBatch('1-1', 'publish_success', {
          task_id: 't-1',
          platform: 'douyin',
          account: '账号A',
          success: true,
          platform_content_id: 'pc-9',
          duration_ms: 1234,
          publish_source: 'cookie',
          timestamp: '2026-08-23T02:00:00.000Z',
        }),
      )
      .mockResolvedValue(null);
    redis.xlen.mockResolvedValue(10);

    service.onModuleInit();

    await waitFor(() => receiver.handleWebhook.mock.calls.length > 0);

    const payload = receiver.handleWebhook.mock.calls[0][0] as WebhookPayload;
    expect(payload.event_type).toBe('publish_success');
    expect(payload.severity).toBe('info');
    expect(payload.task_id).toBe('t-1');
    expect(payload.platform).toBe('douyin');
    expect(payload.account).toBe('账号A');
    expect(payload.occurred_at).toBe(new Date('2026-08-23T02:00:00.000Z').toISOString());
    expect(payload.title).toBe('发布成功');
    expect(payload.data).toMatchObject({ platform_content_id: 'pc-9' });

    await waitFor(() => redis.xack.mock.calls.length > 0);
    expect(redis.xack).toHaveBeenCalledWith(STREAM, GROUP, '1-1');
    expect(service.getStats().ackedTotal).toBe(1);

    // getLag = XLEN(10) − 已 ACK(1) = 9
    await expect(service.getLag()).resolves.toBe(9);
  });

  it('kebab→snake 归一映射：crawl-completed → crawl_success', async () => {
    redis.xreadgroup
      .mockResolvedValueOnce(
        readBatch('2-1', 'crawl-completed', {
          task_id: 't-2',
          platform: 'xiaohongshu',
          crawl_type: 'search',
          results_count: 7,
        }),
      )
      .mockResolvedValue(null);

    service.onModuleInit();

    await waitFor(() => redis.xack.mock.calls.length > 0);

    const payload = receiver.handleWebhook.mock.calls[0][0] as WebhookPayload;
    expect(payload.event_type).toBe('crawl_success');
    expect(payload.title).toBe('爬取任务完成');
    expect(payload.detail).toContain('7');
  });

  it('未知类型降级：WARN + 原样透传入库 + 计数 + 仍然 ACK', async () => {
    redis.xreadgroup
      .mockResolvedValueOnce(readBatch('3-1', 'mystery-event', { foo: 'bar' }))
      .mockResolvedValue(null);

    service.onModuleInit();

    await waitFor(() => redis.xack.mock.calls.length > 0);

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('未知事件类型'));
    const payload = receiver.handleWebhook.mock.calls[0][0] as WebhookPayload;
    expect(payload.event_type).toBe('mystery_event');
    expect(payload.severity).toBe('warning');
    expect(service.getStats().unknownTypeTotal).toBe(1);
  });

  it('失败 3 次后放弃：前 2 次不 ACK，第 3 次 XACK + ERROR + abandoned 计数', async () => {
    receiver.handleWebhook.mockRejectedValue(new Error('db down'));
    redis.xreadgroup
      .mockResolvedValueOnce(
        readBatch('4-1', 'publish_failed', {
          task_id: 't-4',
          platform: 'douyin',
          error_message: 'boom',
        }),
      )
      .mockResolvedValue(null);
    redis.xautoclaim.mockResolvedValue([
      '0-0',
      [
        [
          '4-1',
          [
            'type',
            'publish_failed',
            'data',
            JSON.stringify({ task_id: 't-4', platform: 'douyin', error_message: 'boom' }),
            'timestamp',
            '1787500800',
          ],
        ],
      ],
    ]);

    service.onModuleInit();
    await waitFor(() => receiver.handleWebhook.mock.calls.length >= 1);

    const reclaim = (): Promise<void> =>
      (service as unknown as { reclaimPendingMessages: () => Promise<void> }).reclaimPendingMessages();

    // 第 1 次失败（初始消费）：不 ACK，留 PEL
    expect(redis.xack).not.toHaveBeenCalled();
    expect(service.getStats().abandonedTotal).toBe(0);

    // 第 2 次失败（重投）：仍不 ACK
    await reclaim();
    expect(receiver.handleWebhook).toHaveBeenCalledTimes(2);
    expect(redis.xack).not.toHaveBeenCalled();

    // 第 3 次失败：放弃 → XACK + ERROR 日志 + abandoned 计数
    await reclaim();
    expect(receiver.handleWebhook).toHaveBeenCalledTimes(3);
    expect(redis.xack).toHaveBeenCalledWith(STREAM, GROUP, '4-1');
    expect(service.getStats().abandonedTotal).toBe(1);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('放弃'));
  });

  it('XAUTOCLAIM 重投路径：崩溃遗留孤儿消息被 claim 后成功处理并 ACK', async () => {
    redis.xreadgroup.mockResolvedValue(null);
    redis.xautoclaim.mockResolvedValue([
      '0-0',
      [
        [
          '5-1',
          [
            'type',
            'calibration_divergent',
            'data',
            JSON.stringify({
              publish_record_id: 'pr-1',
              platform: 'douyin',
              account: '账号B',
              max_diff_pct: 35,
              diff_threshold: 20,
            }),
            'timestamp',
            '1787500800',
          ],
        ],
      ],
    ]);

    service.onModuleInit();
    // 等 group 就绪（读循环空转一轮）
    await waitFor(() => redis.xreadgroup.mock.calls.length > 0);

    await (service as unknown as { reclaimPendingMessages: () => Promise<void> }).reclaimPendingMessages();

    expect(receiver.handleWebhook).toHaveBeenCalledTimes(1);
    const payload = receiver.handleWebhook.mock.calls[0][0] as WebhookPayload;
    expect(payload.event_type).toBe('calibration_divergent');
    expect(payload.severity).toBe('warning');
    expect(redis.xack).toHaveBeenCalledWith(STREAM, GROUP, '5-1');
  });

  it('XGROUP BUSYGROUP 幂等：组已存在不报错，循环照常消费', async () => {
    redis.xgroup.mockRejectedValue(new Error('BUSYGROUP Consumer Group name already exists'));
    redis.xreadgroup
      .mockResolvedValueOnce(
        readBatch('6-1', 'publish_started', { task_id: 't-6', platform: 'douyin' }),
      )
      .mockResolvedValue(null);

    service.onModuleInit();

    await waitFor(() => redis.xack.mock.calls.length > 0);
    const payload = receiver.handleWebhook.mock.calls[0][0] as WebhookPayload;
    expect(payload.event_type).toBe('publish_started');
    expect(errorSpy).not.toHaveBeenCalledWith(expect.stringContaining('XGROUP CREATE 失败'));
  });

  it('Redis 不可用：读循环 ERROR + 退避重试，进程不退出', async () => {
    redis.xreadgroup.mockRejectedValue(new Error('connect ECONNREFUSED 127.0.0.1:6379'));

    service.onModuleInit(); // 必须同步返回，不阻断启动

    await waitFor(() => errorSpy.mock.calls.length > 0);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('读循环异常'));
    expect(service.getStats().running).toBe(true);

    // 停机路径可正常收敛（quit 被调用）
    await service.onModuleDestroy();
    expect(redis.quit).toHaveBeenCalled();
  });

  it('优雅停机：await 在途批完成后 quit，停机后不再发起新读取', async () => {
    let resolveInFlight: (v: { received: boolean; processed: boolean }) => void = () => undefined;
    receiver.handleWebhook.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveInFlight = resolve;
        }),
    );
    redis.xreadgroup
      .mockResolvedValueOnce(
        readBatch('8-1', 'publish_success', { task_id: 't-8', platform: 'douyin' }),
      )
      .mockResolvedValue(null);

    service.onModuleInit();
    await waitFor(() => receiver.handleWebhook.mock.calls.length > 0);

    const destroyPromise = service.onModuleDestroy();
    // 在途批未完成前不关闭连接
    await Promise.race([
      destroyPromise,
      new Promise((r) => setTimeout(r, 50)).then(() => 'still-running'),
    ]).then((r) => expect(r).toBe('still-running'));
    expect(redis.quit).not.toHaveBeenCalled();

    resolveInFlight({ received: true, processed: true });
    await destroyPromise;

    expect(redis.quit).toHaveBeenCalled();
    expect(redis.xreadgroup).toHaveBeenCalledTimes(1);
    expect(redis.xack).toHaveBeenCalledWith(STREAM, GROUP, '8-1');
    expect(service.getStats().running).toBe(false);
  });

  it('结构损坏消息（data 非法 JSON）：直接 ACK 丢弃，不进入处理链', async () => {
    redis.xreadgroup
      .mockResolvedValueOnce([STREAM, [['9-1', ['type', 'publish_success', 'data', '{not-json']]]])
      .mockResolvedValue(null);

    service.onModuleInit();

    await waitFor(() => redis.xack.mock.calls.length > 0);
    expect(receiver.handleWebhook).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('无法解析'));
    expect(service.getStats().consumedTotal).toBe(0);
  });
});
