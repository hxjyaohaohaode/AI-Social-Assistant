import { Repository } from 'typeorm';
import { FallbackEventEntity } from '../../../common/fallback/fallback-event.entity';
import {
  FallbackMatrixService,
  FallbackChainError,
} from '../../../common/fallback/fallback-matrix.service';
import { FallbackLayer } from '../../../common/fallback/fallback-strategy.types';
import { PlatformAccountEntity } from '../entities/platform-account.entity';
import { AccountMatrixFallbackService } from './account-matrix-fallback.service';
import type { ProxyManagerService } from './proxy-manager.service';
import type { NotificationService } from '../../notification/notification.service';
import type Redis from 'ioredis';
import type { FallbackOutcome } from '../../../common/fallback/fallback-matrix.service';

/**
 * AccountMatrixFallbackService 单元测试（deep-harden-fallback-matrix Task 3.4）
 *
 * 故障注入场景（任务验证要求 a-e）：
 *   a) 不健康账号 → 自动改派组内健康账号（断言选择条件与事件）
 *   b) 全组不健康 → 挂起 + 双路告警，非假成功
 *   c) 冷却期内账号被跳过；冷却过期（TTL 消失）恢复可选
 *   d) 风控错误 → proxy-manager 切换代理后重试一次
 *   e) 与 3.2 链衔接：账号改派后内层发布兜底链结果（queued 承接）完整透传
 *
 * 外部依赖全部 mock：账号/FallbackEvent 仓库、Redis、通知、代理、ConfigService。
 * 真实平台发布无法本机验证，以故障注入 mock 逼近，标注"待生产实测"。
 *
 * 信息时效：截至 2026-08-14
 */

/** 内层发布链 mock 成功结果（PUBLISH_CHANNEL oauth_api 形状） */
function innerPublished(
  accountId: string,
): FallbackOutcome<{ status: string; postId?: string; publishSource?: string }> {
  return {
    success: true,
    channel: 'oauth_api',
    degraded: false,
    value: { status: 'published', postId: `post-${accountId}`, publishSource: 'oauth_api' },
    traces: [],
    totalDurationMs: 10,
  };
}

function makeAccount(overrides: Partial<PlatformAccountEntity> & { id: string }): PlatformAccountEntity {
  return {
    platform: 'douyin',
    bindingType: 'oauth',
    platformUserId: `uid-${overrides.id}`,
    platformUsername: `user-${overrides.id}`,
    displayName: `账号-${overrides.id}`,
    accessToken: 'tok',
    tokenExpiresAt: new Date(Date.now() + 86_400_000),
    cookieData: null,
    accountStatus: 'active',
    healthScore: 90,
    groupId: 'group-1',
    lastSyncAt: new Date(Date.now() - 3_600_000),
    createdBy: 'user-1',
    proxyConfig: {},
    metadata: {},
    ...overrides,
  } as PlatformAccountEntity;
}

describe('AccountMatrixFallbackService (Task 3.4 账号矩阵兜底链)', () => {
  let matrix: FallbackMatrixService;
  let matrixEvents: unknown[];
  let explicitEvents: unknown[];
  let accountsById: Map<string, PlatformAccountEntity>;
  let activeAccounts: PlatformAccountEntity[];
  let redisGet: jest.Mock;
  let redisSet: jest.Mock;
  let sendSystemAlert: jest.Mock;
  let notifyCreate: jest.Mock;
  let getProxyForAccount: jest.Mock;
  let accountSave: jest.Mock;
  let service: AccountMatrixFallbackService;

  const buildService = (configValues: Record<string, number> = {}): AccountMatrixFallbackService => {
    const configGet = jest.fn((key: string, defaultValue: number) =>
      (key in configValues ? configValues[key] : defaultValue) as number,
    );
    const accountRepo = {
      findOne: jest.fn(async ({ where }: { where: { id: string } }) =>
        accountsById.get(where.id) ?? null,
      ),
      find: jest.fn(async ({ where }: { where: { accountStatus: string } }) =>
        where.accountStatus === 'active' ? activeAccounts : [],
      ),
      save: accountSave,
    };
    const fallbackEventRepo = {
      create: jest.fn((entity: unknown) => entity),
      save: jest.fn(async (entity: unknown) => {
        explicitEvents.push(entity);
        return entity;
      }),
    };
    const notification = { sendSystemAlert, create: notifyCreate };
    const proxyManager = { getProxyForAccount };
    const redis = { get: redisGet, set: redisSet };
    return new AccountMatrixFallbackService(
      matrix,
      accountRepo as unknown as Repository<PlatformAccountEntity>,
      fallbackEventRepo as unknown as Repository<FallbackEventEntity>,
      notification as unknown as NotificationService,
      proxyManager as unknown as ProxyManagerService,
      { get: configGet } as never,
      redis as unknown as Redis,
    );
  };

  const makeParams = (): Parameters<AccountMatrixFallbackService['executePublishWithAccountFallback']>[0] => ({
    recordId: 'rec-1',
    platform: 'douyin',
    accountId: 'acc-1',
    userId: 'user-1',
  });

  beforeEach(() => {
    matrixEvents = [];
    explicitEvents = [];
    const matrixEventRepo = {
      create: jest.fn((entity: unknown) => entity),
      save: jest.fn(async (entity: unknown) => {
        matrixEvents.push(entity);
        return entity;
      }),
    };
    matrix = new FallbackMatrixService(matrixEventRepo as unknown as Repository<FallbackEventEntity>);
    accountsById = new Map();
    activeAccounts = [];
    redisGet = jest.fn(async () => null);
    redisSet = jest.fn(async () => 'OK');
    sendSystemAlert = jest.fn(async () => undefined);
    notifyCreate = jest.fn(async () => ({}) as never);
    getProxyForAccount = jest.fn(() => null);
    accountSave = jest.fn(async (entity: unknown) => entity);
    service = buildService();
    service.onModuleInit();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('策略注册（声明式，禁止隐式散落）', () => {
    it('onModuleInit 注册 ACCOUNT_MATRIX 层，通道链对齐骨架约定', () => {
      const snapshot = matrix.getLayerSnapshot(FallbackLayer.ACCOUNT_MATRIX);
      expect(snapshot).not.toBeNull();
      expect(snapshot?.state).toBe('CLOSED');
      expect(snapshot?.activeChannel).toBe('account_primary');
    });
  });

  describe('场景 a) 不健康账号 → 自动改派组内健康账号', () => {
    it('expired 账号被跳过，组内健康分最高账号顶替并成功，事件与冷却完整', async () => {
      accountsById.set('acc-1', makeAccount({ id: 'acc-1', accountStatus: 'expired', bindingType: 'cookie' }));
      accountsById.set('acc-2', makeAccount({ id: 'acc-2', healthScore: 95 }));
      accountsById.set('acc-3', makeAccount({ id: 'acc-3', healthScore: 70 }));
      activeAccounts = [accountsById.get('acc-2')!, accountsById.get('acc-3')!];
      const publishExecutor = jest.fn(async (account: PlatformAccountEntity) => innerPublished(account.id));

      const result = await service.executePublishWithAccountFallback(makeParams(), publishExecutor);

      // 改派断言：executor 只被调用 1 次且用的是健康分最高的 acc-2（原账号未触碰发布）
      expect(publishExecutor).toHaveBeenCalledTimes(1);
      expect(publishExecutor.mock.calls[0][0].id).toBe('acc-2');
      expect(result.suspended).toBe(false);

      // 矩阵 outcome：group_healthy_substitute 承接、degraded、改派标记
      expect(result.outcome.success).toBe(true);
      expect(result.outcome.channel).toBe('group_healthy_substitute');
      expect(result.outcome.degraded).toBe(true);
      expect(result.outcome.value?.account).toMatchObject({ id: 'acc-2', reassigned: true });
      expect(result.outcome.value?.inner.value?.postId).toBe('post-acc-2');

      // 原账号冷却标记（cookie 绑定 expired → cookie_invalid，TTL 900s）
      expect(redisSet).toHaveBeenCalledWith('account:cooldown:acc-1', 'cookie_invalid', 'EX', 900);

      // 矩阵 triggered 事件（fallbackChannel=group_healthy_substitute）+ 显式冷却事件
      const triggered = matrixEvents.find(
        (e) => (e as { status: string; layer: string }).status === 'triggered',
      ) as { layer: string; channel: string; fallbackChannel: string; resourceId: string } | undefined;
      expect(triggered).toBeDefined();
      expect(triggered?.layer).toBe('ACCOUNT_MATRIX');
      expect(triggered?.fallbackChannel).toBe('group_healthy_substitute');
      expect(triggered?.resourceId).toBe('rec-1');
      const cooldownEvent = explicitEvents.find((e) =>
        String((e as { reason: string }).reason).includes('账号进入冷却'),
      );
      expect(cooldownEvent).toBeDefined();
    });

    it('健康分低于阈值（60）的候选不参与改派', async () => {
      accountsById.set('acc-1', makeAccount({ id: 'acc-1', accountStatus: 'expired' }));
      accountsById.set('acc-low', makeAccount({ id: 'acc-low', healthScore: 59 }));
      activeAccounts = [accountsById.get('acc-low')!];
      const publishExecutor = jest.fn(async (account: PlatformAccountEntity) => innerPublished(account.id));

      const result = await service.executePublishWithAccountFallback(makeParams(), publishExecutor);

      // 唯一"候选"健康分不足 → 全组不可用 → 挂起（非假成功）
      expect(publishExecutor).not.toHaveBeenCalled();
      expect(result.suspended).toBe(true);
    });
  });

  describe('场景 b) 全组不健康 → 挂起 + 告警（禁止假成功）', () => {
    it('唯一健康账号也被封 → suspended + 双路告警 + failed 事件', async () => {
      accountsById.set('acc-1', makeAccount({ id: 'acc-1', accountStatus: 'banned' }));
      activeAccounts = []; // 组内无任何 active 账号
      getProxyForAccount.mockReturnValue(null); // 无代理可切换
      const publishExecutor = jest.fn(async (account: PlatformAccountEntity) => innerPublished(account.id));

      const result = await service.executePublishWithAccountFallback(makeParams(), publishExecutor);

      // 挂起而非假成功：executor 0 次调用、outcome 失败、错误为链路聚合
      expect(publishExecutor).not.toHaveBeenCalled();
      expect(result.suspended).toBe(true);
      expect(result.suspendReason).toContain('挂起');
      expect(result.outcome.success).toBe(false);
      expect(result.outcome.error).toBeInstanceOf(FallbackChainError);

      // 双路告警：系统广播 + 任务归属用户
      expect(sendSystemAlert).toHaveBeenCalledTimes(1);
      expect(sendSystemAlert.mock.calls[0][0]).toContain('账号矩阵发布任务挂起');
      expect(notifyCreate).toHaveBeenCalledWith(
        'user-1',
        'account_matrix_suspended',
        expect.any(String),
        expect.stringContaining('挂起'),
        expect.objectContaining({ recordId: 'rec-1', platform: 'douyin' }),
      );

      // 矩阵 failed 事件（resourceId=发布记录）+ 原账号冷却标记（banned 1800s）
      const failed = matrixEvents.find((e) => (e as { status: string }).status === 'failed');
      expect(failed).toBeDefined();
      expect(redisSet).toHaveBeenCalledWith('account:cooldown:acc-1', 'banned', 'EX', 1800);
    });
  });

  describe('场景 c) 冷却期跳过与过期恢复', () => {
    it('冷却中的高健康分候选被跳过，改派次优账号', async () => {
      accountsById.set('acc-1', makeAccount({ id: 'acc-1', accountStatus: 'expired' }));
      accountsById.set('acc-2', makeAccount({ id: 'acc-2', healthScore: 95 }));
      accountsById.set('acc-3', makeAccount({ id: 'acc-3', healthScore: 80 }));
      activeAccounts = [accountsById.get('acc-2')!, accountsById.get('acc-3')!];
      redisGet.mockImplementation(async (key: string) =>
        key === 'account:cooldown:acc-2' ? 'rate_limited' : null,
      );
      const publishExecutor = jest.fn(async (account: PlatformAccountEntity) => innerPublished(account.id));

      const result = await service.executePublishWithAccountFallback(makeParams(), publishExecutor);

      expect(publishExecutor.mock.calls[0][0].id).toBe('acc-3');
      expect(result.outcome.success).toBe(true);
      expect(result.outcome.channel).toBe('group_healthy_substitute');
    });

    it('冷却过期（标记消失）后账号恢复可选', async () => {
      accountsById.set('acc-1', makeAccount({ id: 'acc-1', accountStatus: 'expired' }));
      accountsById.set('acc-2', makeAccount({ id: 'acc-2', healthScore: 95 }));
      activeAccounts = [accountsById.get('acc-2')!];
      // TTL 已过：Redis 无冷却标记 → acc-2 恢复可选
      redisGet.mockResolvedValue(null);
      const publishExecutor = jest.fn(async (account: PlatformAccountEntity) => innerPublished(account.id));

      const result = await service.executePublishWithAccountFallback(makeParams(), publishExecutor);

      expect(publishExecutor.mock.calls[0][0].id).toBe('acc-2');
      expect(result.outcome.success).toBe(true);
    });

    it('原账号冷却中 → 主通道直接判定不健康并改派', async () => {
      accountsById.set('acc-1', makeAccount({ id: 'acc-1' })); // 字段全健康
      accountsById.set('acc-2', makeAccount({ id: 'acc-2', healthScore: 88 }));
      activeAccounts = [accountsById.get('acc-2')!];
      redisGet.mockImplementation(async (key: string) =>
        key === 'account:cooldown:acc-1' ? 'risk_control' : null,
      );
      const publishExecutor = jest.fn(async (account: PlatformAccountEntity) => innerPublished(account.id));

      const result = await service.executePublishWithAccountFallback(makeParams(), publishExecutor);

      expect(publishExecutor.mock.calls[0][0].id).toBe('acc-2');
      expect(result.outcome.value?.account.reassigned).toBe(true);
    });
  });

  describe('场景 d) 风控错误 → 切换代理重试一次', () => {
    it('发布返回风控 → 无替代候选 → proxy_pool 切代理用原账号重试成功', async () => {
      accountsById.set('acc-1', makeAccount({ id: 'acc-1' }));
      activeAccounts = []; // 无组内替代 → group_healthy_substitute 失败后进入 proxy_pool
      getProxyForAccount.mockReturnValue({ host: '127.0.0.1', port: 8080, protocol: 'http' });
      const publishExecutor = jest
        .fn()
        .mockImplementationOnce(async () => {
          // 第一次：平台返回风控类错误（内层链全失败的聚合 message）
          return {
            success: false,
            channel: null,
            degraded: true,
            error: new Error('发布通道全链失败: 平台返回 账号已被风控限制发布 (risk_control)'),
            traces: [],
            totalDurationMs: 5,
          } as unknown as FallbackOutcome<{ status: string; postId?: string; publishSource?: string }>;
        })
        .mockImplementationOnce(async (account: PlatformAccountEntity) => innerPublished(account.id));

      const result = await service.executePublishWithAccountFallback(makeParams(), publishExecutor);

      // 两次执行均为原账号（代理切换不换账号）；重试恰好一次
      expect(publishExecutor).toHaveBeenCalledTimes(2);
      expect(publishExecutor.mock.calls.every((c) => c[0].id === 'acc-1')).toBe(true);
      expect(result.outcome.success).toBe(true);
      expect(result.outcome.channel).toBe('proxy_pool');

      // 代理切换落库：账号 proxyConfig 写入 risk_control_retry 标记
      expect(accountSave).toHaveBeenCalledTimes(1);
      const savedAccount = accountSave.mock.calls[0][0] as PlatformAccountEntity;
      expect(savedAccount.proxyConfig).toMatchObject({
        host: '127.0.0.1',
        port: 8080,
        reason: 'risk_control_retry',
      });

      // 风控原账号立即冷却（TTL 1200s）
      expect(redisSet).toHaveBeenCalledWith('account:cooldown:acc-1', 'risk_control', 'EX', 1200);

      // 通道尝试顺序：account_primary → group_healthy_substitute(无候选) → proxy_pool(承接)
      expect(result.outcome.traces.map((t) => t.channel)).toEqual([
        'account_primary',
        'group_healthy_substitute',
        'proxy_pool',
      ]);
    });

    it('无代理配置 → proxy_pool 跳过 → 冷却后全组不可用挂起', async () => {
      accountsById.set('acc-1', makeAccount({ id: 'acc-1' }));
      activeAccounts = [];
      getProxyForAccount.mockReturnValue(null);
      const publishExecutor = jest.fn().mockImplementation(async () => {
        return {
          success: false,
          channel: null,
          degraded: true,
          error: new Error('blocked: 账号已被风控限制'),
          traces: [],
          totalDurationMs: 5,
        } as unknown as FallbackOutcome<{ status: string; postId?: string; publishSource?: string }>;
      });

      const result = await service.executePublishWithAccountFallback(makeParams(), publishExecutor);

      expect(result.suspended).toBe(true);
      expect(result.outcome.traces.map((t) => t.channel)).toContain('proxy_pool');
      expect(result.outcome.traces.find((t) => t.channel === 'proxy_pool')?.error).toContain('无可切换代理');
    });
  });

  describe('场景 e) 与 3.2 发布兜底链衔接（改派后内层结果透传）', () => {
    it('改派账号的内层 republish_queue queued 承接完整透传（非最终成功不误标 published）', async () => {
      accountsById.set('acc-1', makeAccount({ id: 'acc-1', accountStatus: 'expired' }));
      accountsById.set('acc-2', makeAccount({ id: 'acc-2', healthScore: 92 }));
      activeAccounts = [accountsById.get('acc-2')!];
      const publishExecutor = jest.fn(async (account: PlatformAccountEntity): Promise<
        FallbackOutcome<{ status: string; publishSource: string }>
      > => ({
        // 3.2 链末步：全部同步通道失败入重发队列，业务态 queued（非最终成功）
        success: true,
        channel: 'republish_queue',
        degraded: true,
        value: { status: 'queued', publishSource: 'republish_queue' },
        traces: [],
        totalDurationMs: 8,
      }));

      const result = await service.executePublishWithAccountFallback(makeParams(), publishExecutor);

      // 改派到 acc-2 且内层 queued 语义完整透传给调用方（PublishProcessor 据此置 queued）
      expect(publishExecutor.mock.calls[0][0].id).toBe('acc-2');
      expect(result.outcome.success).toBe(true);
      expect(result.outcome.channel).toBe('group_healthy_substitute');
      expect(result.outcome.value?.inner.success).toBe(true);
      expect(result.outcome.value?.inner.channel).toBe('republish_queue');
      expect(result.outcome.value?.inner.value?.status).toBe('queued');
    });
  });
});