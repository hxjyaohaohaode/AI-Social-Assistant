import { Repository } from 'typeorm';
import { PublishRecordEntity } from '../../modules/publish/entities/publish-record.entity';
import { PublishRetryProcessor } from './publish-retry.processor';
import { FallbackChainError } from '../../common/fallback/fallback-matrix.service';
import { FallbackLayer } from '../../common/fallback/fallback-strategy.types';

/**
 * PublishRetryProcessor 单元测试（deep-harden-fallback-matrix Task 3.2 + 3.4 适配）
 *
 * 故障注入场景（spec 验证要求 c + Task 3.4 挂起语义）：
 *   - 退避重试成功态：重走兜底链成功 → 记录 published + 通道审计信息 + 用户推送
 *   - 非最终失败态：保持 queued + throw（触发 BullMQ 指数退避下一次重试）
 *   - 最终失败态：attempts 耗尽 → 记录明确 failed + 原因 + 双路告警（系统广播 + 归属用户）
 *   - 记录不存在：静默跳过（非假成功）
 *   - Task 3.4：全组不健康 → 账号矩阵返回 suspended → 记录 pending 挂起（不 throw 不再退避）
 *
 * 外部依赖全部 mock：AccountMatrixFallbackService（外层矩阵，wrapper 透传 executor 结果）/
 * PublishFallbackService（内层兜底链）/ NotificationService / NotificationGateway /
 * ContentService / TypeORM Repository。BullMQ Job 对象以最小形状 mock。
 *
 * 信息时效：截至 2026-08-14
 */

/** 构造 BullMQ Job mock（仅暴露 processor 消费的字段） */
function makeJob(overrides: {
  attemptsStarted: number;
  attempts?: number;
  recordId?: string;
}): { job: Record<string, unknown>; data: Record<string, unknown> } {
  const data = {
    recordId: overrides.recordId ?? 'rec-1',
    contentId: 'content-1',
    platform: 'douyin',
    accountId: 'acc-1',
    userId: 'user-1',
  };
  const job = {
    data,
    attemptsStarted: overrides.attemptsStarted,
    opts: { attempts: overrides.attempts ?? 3 },
  };
  return { job, data };
}

/** 构造发布记录实体 mock */
function makeRecord(overrides: Partial<PublishRecordEntity> = {}): PublishRecordEntity {
  return {
    id: 'rec-1',
    contentId: 'content-1',
    platform: 'douyin',
    accountId: 'acc-1',
    platformPostId: '',
    platformPostUrl: '',
    status: 'queued',
    createdBy: 'user-1',
    scheduledAt: null,
    publishedAt: null,
    errorMessage: '',
    retryCount: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as unknown as PublishRecordEntity;
}

/** 全链失败 outcome mock */
function makeFailedOutcome() {
  return {
    success: false,
    channel: null,
    error: new FallbackChainError(FallbackLayer.PUBLISH_CHANNEL, [
      { channel: 'oauth_api', success: false, attempts: 1, durationMs: 10, error: 'oauth down' },
      { channel: 'cookie_bridge', success: false, attempts: 1, durationMs: 10, error: 'bridge down' },
      { channel: 'python_spawn', success: false, attempts: 1, durationMs: 10, error: 'spawn down' },
      { channel: 'republish_queue', success: false, attempts: 0, durationMs: 0, error: '执行器未接入', skipped: true },
    ]),
    degraded: true,
    traces: [],
    totalDurationMs: 30,
  };
}

describe('PublishRetryProcessor (Task 3.2 发布重发队列消费 + Task 3.4 账号矩阵)', () => {
  let processor: PublishRetryProcessor;
  let findOne: jest.Mock;
  let save: jest.Mock;
  let executePublishWithFallback: jest.Mock;
  let executeAccountMatrix: jest.Mock;
  let sendSystemAlert: jest.Mock;
  let notificationCreate: jest.Mock;
  let sendToUser: jest.Mock;

  beforeEach(() => {
    findOne = jest.fn();
    save = jest.fn(async (record: PublishRecordEntity) => record);
    executePublishWithFallback = jest.fn();
    sendSystemAlert = jest.fn();
    notificationCreate = jest.fn();
    sendToUser = jest.fn();

    // Task 3.4：外层账号矩阵 mock——健康账号直通 executor（内层 PUBLISH_CHANNEL 链），
    // 成功包装为 account_primary 承接；失败原样透传（结构等价于矩阵全链失败 outcome）
    executeAccountMatrix = jest.fn(async (_params: unknown, executor: (account: unknown) => unknown) => {
      const account = { id: 'acc-1', platform: 'douyin', displayName: '账号一' };
      const inner = (await executor(account)) as { success: boolean };
      if (inner.success) {
        return {
          outcome: {
            success: true,
            channel: 'account_primary',
            degraded: false,
            value: {
              inner,
              account: { id: 'acc-1', displayName: '账号一', platform: 'douyin', reassigned: false },
            },
            traces: [],
            totalDurationMs: 0,
          },
          suspended: false,
          suspendReason: null,
        };
      }
      return { outcome: inner, suspended: false, suspendReason: null };
    });

    processor = new PublishRetryProcessor(
      { findOne, save } as unknown as Repository<PublishRecordEntity>,
      { findById: jest.fn().mockResolvedValue({ title: '重试内容', body: 'b', hashtags: [] }) } as never,
      { executePublishWithFallback } as never,
      { executePublishWithAccountFallback: executeAccountMatrix } as never,
      { sendSystemAlert, create: notificationCreate } as never,
      { sendToUser } as never,
    );
  });

  it('入队时配置的执行参数透传：allowQueueFallback=false（防入队循环）', async () => {
    findOne.mockResolvedValue(makeRecord());
    executePublishWithFallback.mockResolvedValue({
      success: true,
      channel: 'cookie_bridge',
      degraded: true,
      value: { status: 'published', postId: 'cb-9', postUrl: 'u', publishSource: 'cookie_bridge' },
      traces: [],
      totalDurationMs: 100,
    });

    const { job } = makeJob({ attemptsStarted: 1 });
    await processor.process(job as never);

    expect(executePublishWithFallback).toHaveBeenCalledWith(
      expect.objectContaining({ recordId: 'rec-1', platform: 'douyin' }),
      { allowQueueFallback: false },
    );
  });

  it('重试成功态：记录 published + 通道审计 + 用户推送', async () => {
    const record = makeRecord();
    findOne.mockResolvedValue(record);
    executePublishWithFallback.mockResolvedValue({
      success: true,
      channel: 'python_spawn',
      degraded: true,
      value: {
        status: 'published',
        postId: 'sp-9',
        postUrl: 'https://example.com/sp-9',
        publishSource: 'python_spawn',
      },
      traces: [],
      totalDurationMs: 900,
    });

    const { job } = makeJob({ attemptsStarted: 2 });
    const result = (await processor.process(job as never)) as Record<string, unknown>;

    expect(record.status).toBe('published');
    expect(record.platformPostId).toBe('sp-9');
    expect(record.publishedAt).toBeInstanceOf(Date);
    expect(record.errorMessage).toContain('重发队列退避重试成功');
    expect(record.errorMessage).toContain('python_spawn');
    expect(save).toHaveBeenCalled();
    expect(sendToUser).toHaveBeenCalledWith(
      'user-1',
      'publish:result',
      expect.objectContaining({ status: 'published', retrySucceeded: true }),
    );
    expect(result).toMatchObject({ postId: 'sp-9', channel: 'python_spawn' });
    // 成功态不告警
    expect(sendSystemAlert).not.toHaveBeenCalled();
  });

  it('非最终失败态：记录保持 queued + throw 触发 BullMQ 退避重试', async () => {
    const record = makeRecord();
    findOne.mockResolvedValue(record);
    executePublishWithFallback.mockResolvedValue(makeFailedOutcome());

    const { job } = makeJob({ attemptsStarted: 1, attempts: 3 });
    await expect(processor.process(job as never)).rejects.toThrow('兜底矩阵全链失败');

    expect(record.status).toBe('queued');
    expect(record.retryCount).toBe(1);
    expect(record.errorMessage).toContain('兜底矩阵全链失败');
    expect(record.errorMessage).toContain('attempt=1/3');
    expect(sendSystemAlert).not.toHaveBeenCalled();
  });

  it('最终失败态：记录明确 failed + 原因 + 双路告警（系统广播 + 归属用户）', async () => {
    const record = makeRecord({ createdBy: 'user-7' });
    findOne.mockResolvedValue(record);
    executePublishWithFallback.mockResolvedValue(makeFailedOutcome());

    const { job } = makeJob({ attemptsStarted: 3, attempts: 3 });
    const result = (await processor.process(job as never)) as Record<string, unknown>;

    // 状态明确 failed（禁止假成功），原因含各通道明细
    expect(record.status).toBe('failed');
    expect(record.errorMessage).toContain('oauth down');
    expect(record.errorMessage).toContain('cookie_bridge');
    expect(record.errorMessage).toContain('attempt=3/3');

    // 双路告警
    expect(sendSystemAlert).toHaveBeenCalledTimes(1);
    expect(sendSystemAlert).toHaveBeenCalledWith(
      '发布重发队列最终失败',
      expect.stringContaining('rec-1'),
    );
    expect(notificationCreate).toHaveBeenCalledWith(
      'user-7',
      'publish_retry_failed',
      '发布最终失败',
      expect.stringContaining('重试内容'),
      expect.objectContaining({ recordId: 'rec-1' }),
    );
    expect(sendToUser).toHaveBeenCalledWith(
      'user-7',
      'publish:result',
      expect.objectContaining({ status: 'failed', finalFailed: true }),
    );
    // attempts 已耗尽：返回完成态而非再 throw
    expect(result).toMatchObject({ finalFailed: true, recordId: 'rec-1' });
  });

  it('发布记录不存在：静默跳过（无状态可落，非假成功）', async () => {
    findOne.mockResolvedValue(null);

    const { job } = makeJob({ attemptsStarted: 1, recordId: 'rec-gone' });
    const result = (await processor.process(job as never)) as Record<string, unknown>;

    expect(result).toMatchObject({ skipped: true });
    expect(executePublishWithFallback).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('Task 3.4 全组不健康：账号矩阵返回 suspended → 记录 pending 挂起（不 throw 不再退避）', async () => {
    const record = makeRecord();
    findOne.mockResolvedValue(record);
    executeAccountMatrix.mockResolvedValue({
      outcome: makeFailedOutcome(),
      suspended: true,
      suspendReason: '平台 douyin 原账号及组内全部候选账号不可用（最近失败类别=banned），发布记录 rec-1 挂起',
    });

    const { job } = makeJob({ attemptsStarted: 1 });
    const result = (await processor.process(job as never)) as Record<string, unknown>;

    // 挂起而非失败：pending + 原因；BullMQ 完成态（账号未恢复前退避重试无意义）
    expect(record.status).toBe('pending');
    expect(record.errorMessage).toContain('账号矩阵全组不健康');
    expect(record.errorMessage).toContain('挂起');
    expect(result).toMatchObject({ suspended: true, recordId: 'rec-1' });
    expect(sendToUser).toHaveBeenCalledWith(
      'user-1',
      'publish:result',
      expect.objectContaining({ status: 'pending', suspended: true }),
    );
    // 挂起告警由账号矩阵服务内发出（双路），processor 不重复告警
    expect(sendSystemAlert).not.toHaveBeenCalled();
    // 内层发布链从未执行（账号在矩阵层已挂起）
    expect(executePublishWithFallback).not.toHaveBeenCalled();
  });
});