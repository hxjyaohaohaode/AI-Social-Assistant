/**
 * AccountMatrixFallbackService — 账号矩阵兜底链（deep-harden-fallback-matrix Task 3.4）
 *
 * 职责（ACCOUNT_MATRIX 层，通道名对齐 fallback-strategy.types.ts 头部约定）：
 *   account_primary → group_healthy_substitute → proxy_pool → cooldown_reassign
 *     - account_primary          主链路：任务绑定账号本地健康检查（不调平台 API，
 *                                 防健康检查触发风控）→ 健康则执行发布
 *     - group_healthy_substitute 兜底 1：原账号不健康/发布失败 → 组内健康账号顶替
 *                                 （healthScore DESC + lastSyncAt DESC，无权重字段，报告说明）
 *     - proxy_pool               兜底 2：发布返回风控/封禁类错误 → proxy-manager
 *                                 切换代理（写入账号 proxyConfig）后原账号重试一次
 *     - cooldown_reassign        兜底 3：原账号 Redis 冷却标记（account:cooldown:*，
 *                                 TTL 按类别）+ 最后一轮改派；全组不健康 → 任务挂起
 *                                 + NotificationService 告警，禁止假成功
 *
 * 与 Task 3.2 衔接：发布执行器由调用方注入（PublishProcessor/PublishRetryProcessor
 * 传入双轨决策 + PublishFallbackService.executePublishWithAccountFallback），
 * 账号矩阵在外层选定账号，PUBLISH_CHANNEL 层用该账号走 oauth→cookie→spawn→queue 链。
 *
 * 策略参数（ConfigService 可配置，禁止隐式散落）：
 *   ACCOUNT_MATRIX_FAILURE_THRESHOLD        默认 3（层状态机阈值，跨账号共享粒度见下）
 *   ACCOUNT_MATRIX_COOLDOWN_SECONDS         默认 300（层 OPEN 冷却）
 *   ACCOUNT_MATRIX_MAX_RETRIES              默认 0（改派/换代理本身就是重试，通道内不叠加）
 *   ACCOUNT_MATRIX_HALF_OPEN_PROBE_SECONDS  默认 60
 *   ACCOUNT_MATRIX_MIN_HEALTH_SCORE         默认 60（替代候选健康分下限）
 *
 * 粒度取舍（诚实声明）：矩阵层状态机是"层级"口径（同 3.2/3.3），OPEN 期间所有任务
 * 跳过原账号直接改派——对系统性账号故障期加速改派有正面意义；账号粒度的精确冷却
 * 由 Redis 标记（account:cooldown:accountId）承载，与层状态机互补。
 *
 * 事件：改派/降级由矩阵自动落 fallback_events；冷却标记与挂起告警由本服务显式落
 * fallback_events（layer=ACCOUNT_MATRIX），监控页统一可查。
 *
 * 信息时效：截至 2026-08-14
 */
import { Injectable, Logger, OnModuleInit, Optional, Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type Redis from 'ioredis';
import { REDIS_DEFAULT_CLIENT } from '../../../common/redis/redis.module';
import {
  FallbackMatrixService,
  FallbackOutcome,
} from '../../../common/fallback/fallback-matrix.service';
import { FallbackEventEntity } from '../../../common/fallback/fallback-event.entity';
import { FallbackLayer } from '../../../common/fallback/fallback-strategy.types';
import { NotificationService } from '../../notification/notification.service';
import { PlatformAccountEntity } from '../entities/platform-account.entity';
import { ProxyManagerService } from './proxy-manager.service';
import {
  ACCOUNT_CATEGORY_COOLDOWN_SECONDS,
  ACCOUNT_COOLDOWN_PREFIX,
  AccountChannelError,
  AccountFailureCategory,
  AccountHealthAssessment,
  AccountMatrixExecutionParams,
  AccountMatrixOutcome,
  AccountMatrixValue,
  AccountSuspendedError,
  DEFAULT_MIN_HEALTH_SCORE,
  DEFAULT_PUBLISH_FAILURE_CATEGORY,
  RISK_CONTROL_ERROR_PATTERN,
  resolveAccountDisplayName,
} from './account-matrix-fallback.types';

/** 单次执行的通道间共享状态（闭包传递，矩阵骨架无通道间上下文机制） */
interface ExecutionState {
  usedAccountIds: Set<string>;
  suspended: boolean;
  suspendReason: string | null;
  lastFailureCategory: AccountFailureCategory;
}

/** 发布执行器：接收选定账号，返回内层发布链结果（PUBLISH_CHANNEL 层 outcome） */
export type PublishExecutor<T> = (
  account: PlatformAccountEntity,
) => Promise<FallbackOutcome<T>>;

@Injectable()
export class AccountMatrixFallbackService implements OnModuleInit {
  private readonly logger = new Logger(AccountMatrixFallbackService.name);

  constructor(
    private readonly fallbackMatrix: FallbackMatrixService,
    @InjectRepository(PlatformAccountEntity)
    private readonly accountRepo: Repository<PlatformAccountEntity>,
    @InjectRepository(FallbackEventEntity)
    private readonly fallbackEventRepo: Repository<FallbackEventEntity>,
    private readonly notificationService: NotificationService,
    private readonly proxyManager: ProxyManagerService,
    private readonly configService: ConfigService,
    @Optional() @Inject(REDIS_DEFAULT_CLIENT) private readonly redis?: Redis,
  ) {}

  /** 注册 ACCOUNT_MATRIX 层声明式策略（禁止隐式策略散落） */
  onModuleInit(): void {
    this.fallbackMatrix.registerLayer({
      layer: FallbackLayer.ACCOUNT_MATRIX,
      primary: {
        channel: 'account_primary',
        executor: 'AccountMatrixFallbackService',
        degradeCondition: '任务绑定账号健康检查不通过（Cookie 失效/OAuth 过期/限流/封禁/冷却中）或发布失败',
      },
      fallbacks: [
        {
          channel: 'group_healthy_substitute',
          executor: 'AccountMatrixFallbackService',
          degradeCondition: '原账号不健康或发布失败，同组健康账号按健康分顶替',
        },
        {
          channel: 'proxy_pool',
          executor: 'AccountMatrixFallbackService + ProxyManagerService',
          degradeCondition: '发布返回风控/封禁类错误，切换代理后原账号重试一次',
        },
        {
          channel: 'cooldown_reassign',
          executor: 'AccountMatrixFallbackService',
          degradeCondition: '原账号进入冷却，最后改派；全组不健康则挂起任务并告警',
        },
      ],
      policy: {
        failureThreshold: this.configService.get<number>('ACCOUNT_MATRIX_FAILURE_THRESHOLD', 3),
        cooldownSeconds: this.configService.get<number>('ACCOUNT_MATRIX_COOLDOWN_SECONDS', 300),
        maxRetries: this.configService.get<number>('ACCOUNT_MATRIX_MAX_RETRIES', 0),
        halfOpenProbeSeconds: this.configService.get<number>(
          'ACCOUNT_MATRIX_HALF_OPEN_PROBE_SECONDS',
          60,
        ),
      },
    });
    this.logger.log(
      'ACCOUNT_MATRIX 兜底链已注册: account_primary → group_healthy_substitute → proxy_pool → cooldown_reassign',
    );
  }

  /**
   * 账号选择 + 发布执行统一入口（外层账号矩阵，内层 PUBLISH_CHANNEL 链由 executor 承载）。
   *
   * @returns suspended=true 表示全组不健康任务挂起（调用方置 pending + 原因，禁止假成功）；
   *          其余按矩阵 outcome 语义处理。
   */
  async executePublishWithAccountFallback<T>(
    params: AccountMatrixExecutionParams,
    publishExecutor: PublishExecutor<T>,
  ): Promise<AccountMatrixOutcome<T>> {
    const state: ExecutionState = {
      usedAccountIds: new Set([params.accountId]),
      suspended: false,
      suspendReason: null,
      lastFailureCategory: DEFAULT_PUBLISH_FAILURE_CATEGORY,
    };

    const outcome = await this.fallbackMatrix.executeWithFallback(
      FallbackLayer.ACCOUNT_MATRIX,
      () => this.runWithPrimaryAccount(params, publishExecutor, state),
      [
        () => this.runWithHealthySubstitute(params, publishExecutor, state),
        () => this.runWithProxySwitch(params, publishExecutor, state),
        () => this.runCooldownReassign(params, publishExecutor, state),
      ],
      { resourceId: params.recordId, traceId: params.recordId },
    );

    return {
      outcome,
      suspended: state.suspended,
      suspendReason: state.suspendReason,
    };
  }

  // ---------- 通道 1：account_primary（原账号健康检查 + 发布） ----------

  private async runWithPrimaryAccount<T>(
    params: AccountMatrixExecutionParams,
    publishExecutor: PublishExecutor<T>,
    state: ExecutionState,
  ): Promise<AccountMatrixValue<T>> {
    const account = await this.accountRepo.findOne({ where: { id: params.accountId } });
    if (!account) {
      throw new AccountChannelError(`任务绑定账号 ${params.accountId} 不存在`, 'disabled');
    }
    const assessment = await this.assessAccountHealth(account);
    if (!assessment.healthy) {
      await this.markCooldown(params.accountId, assessment.category!);
      throw new AccountChannelError(
        `原账号不健康(${assessment.category}): ${assessment.reason}`,
        assessment.category!,
      );
    }
    return await this.executePublish(account, publishExecutor, false, state);
  }

  // ---------- 通道 2：group_healthy_substitute（组内健康账号顶替） ----------

  private async runWithHealthySubstitute<T>(
    params: AccountMatrixExecutionParams,
    publishExecutor: PublishExecutor<T>,
    state: ExecutionState,
  ): Promise<AccountMatrixValue<T>> {
    const candidate = await this.pickHealthySubstitute(params, state);
    if (!candidate) {
      throw new AccountChannelError(
        '组内无健康替代账号（活跃且健康分达标且非冷却中）',
        state.lastFailureCategory,
      );
    }
    return await this.executePublish(candidate, publishExecutor, true, state);
  }

  // ---------- 通道 3：proxy_pool（风控 → 切换代理重试一次） ----------

  private async runWithProxySwitch<T>(
    params: AccountMatrixExecutionParams,
    publishExecutor: PublishExecutor<T>,
    state: ExecutionState,
  ): Promise<AccountMatrixValue<T>> {
    const account = await this.accountRepo.findOne({ where: { id: params.accountId } });
    if (!account) {
      throw new AccountChannelError(`原账号 ${params.accountId} 不存在，无法代理重试`, 'disabled');
    }
    const proxy = this.proxyManager.getProxyForAccount(params.accountId, params.platform);
    if (!proxy) {
      throw new AccountChannelError(
        '无可切换代理（proxy-manager 未返回配置），代理通道跳过',
        state.lastFailureCategory,
      );
    }
    // 切换代理 = 写入账号 proxyConfig 并持久化（下游发布/spawn 读取该字段生效）
    account.proxyConfig = {
      ...proxy,
      switchedAt: new Date().toISOString(),
      reason: 'risk_control_retry',
    };
    await this.accountRepo.save(account);
    this.logger.warn(
      `代理切换重试: accountId=${params.accountId} proxy=${proxy.host}:${proxy.port} ` +
        `category=${state.lastFailureCategory}`,
    );
    // 矩阵 policy.maxRetries=0 → 本通道仅此一次（"切换代理后重试一次"语义）
    return await this.executePublish(account, publishExecutor, false, state);
  }

  // ---------- 通道 4：cooldown_reassign（冷却 + 最后改派 / 全组挂起） ----------

  private async runCooldownReassign<T>(
    params: AccountMatrixExecutionParams,
    publishExecutor: PublishExecutor<T>,
    state: ExecutionState,
  ): Promise<AccountMatrixValue<T>> {
    // 原账号补冷却标记（健康检查失败路径已在通道 1 打过，此处覆盖风控/发布失败路径）
    await this.markCooldown(params.accountId, state.lastFailureCategory);

    const candidate = await this.pickHealthySubstitute(params, state);
    if (candidate) {
      return await this.executePublish(candidate, publishExecutor, true, state);
    }

    // 全组不健康 → 任务挂起 + 告警（禁止假成功）
    const reason =
      `平台 ${params.platform} 原账号及组内全部候选账号不可用` +
      `（最近失败类别=${state.lastFailureCategory}），发布记录 ${params.recordId} 挂起`;
    state.suspended = true;
    state.suspendReason = reason;
    await this.alertSuspended(params, reason);
    throw new AccountSuspendedError(reason);
  }

  // ---------- 公共执行/筛选/健康判定 ----------

  /** 用选定账号执行内层发布链；内层失败按错误文本判定风控类别后抛错交矩阵降级 */
  private async executePublish<T>(
    account: PlatformAccountEntity,
    publishExecutor: PublishExecutor<T>,
    reassigned: boolean,
    state: ExecutionState,
  ): Promise<AccountMatrixValue<T>> {
    state.usedAccountIds.add(account.id);
    const inner = await publishExecutor(account);
    if (inner.success) {
      return {
        inner,
        account: {
          id: account.id,
          displayName: resolveAccountDisplayName(account),
          platform: account.platform,
          reassigned,
        },
      };
    }
    const message = inner.error?.message ?? '内层发布链失败（未返回明细）';
    const category: AccountFailureCategory = RISK_CONTROL_ERROR_PATTERN.test(message)
      ? 'risk_control'
      : DEFAULT_PUBLISH_FAILURE_CATEGORY;
    state.lastFailureCategory = category;
    // 风控类失败立即冷却该账号（继续发布会加重封禁；proxy_pool 承接成功也需冷却）
    if (category === 'risk_control') {
      await this.markCooldown(account.id, 'risk_control');
    }
    throw new AccountChannelError(`账号 ${account.id} 发布失败(${category}): ${message}`, category);
  }

  /**
   * 组内健康替代候选筛选：同平台 + 同组（原账号无组则同平台）+ active +
   * healthScore ≥ 阈值 + 非冷却中 + 未在本次执行中尝试过；
   * 排序 healthScore DESC → lastSyncAt DESC（实体无权重字段，报告说明）。
   */
  private async pickHealthySubstitute(
    params: AccountMatrixExecutionParams,
    state: ExecutionState,
  ): Promise<PlatformAccountEntity | null> {
    const minScore = this.configService.get<number>(
      'ACCOUNT_MATRIX_MIN_HEALTH_SCORE',
      DEFAULT_MIN_HEALTH_SCORE,
    );
    const [origin, actives] = await Promise.all([
      this.accountRepo.findOne({ where: { id: params.accountId } }),
      this.accountRepo.find({
        where: {
          platform: params.platform as PlatformAccountEntity['platform'],
          accountStatus: 'active',
        },
      }),
    ]);

    const sameGroup = actives.filter((a) => {
      if (state.usedAccountIds.has(a.id)) return false;
      if (a.healthScore < minScore) return false;
      if (origin?.groupId) return a.groupId === origin.groupId;
      return true; // 原账号未分组 → 退化为同平台全部健康账号
    });

    const eligible: PlatformAccountEntity[] = [];
    for (const account of sameGroup) {
      if (!(await this.isCoolingDown(account.id))) eligible.push(account);
    }
    eligible.sort((a, b) => {
      if (b.healthScore !== a.healthScore) return b.healthScore - a.healthScore;
      const aTime = a.lastSyncAt ? new Date(a.lastSyncAt).getTime() : 0;
      const bTime = b.lastSyncAt ? new Date(b.lastSyncAt).getTime() : 0;
      return bTime - aTime;
    });
    return eligible[0] ?? null;
  }

  /**
   * 本地健康判定（不调用平台 API，避免健康检查触发风控）：
   * 冷却标记 > banned/disabled > expired（按绑定方式分类）> OAuth token 过期 > 低健康分。
   */
  private async assessAccountHealth(account: PlatformAccountEntity): Promise<AccountHealthAssessment> {
    const cooldownCategory = await this.readCooldown(account.id);
    if (cooldownCategory) {
      return { healthy: false, category: cooldownCategory as AccountFailureCategory, reason: `账号冷却中（类别=${cooldownCategory}）` };
    }
    if (account.accountStatus === 'banned') {
      return { healthy: false, category: 'banned', reason: '账号已封禁' };
    }
    if (account.accountStatus === 'disabled') {
      return { healthy: false, category: 'disabled', reason: '账号已禁用' };
    }
    if (account.accountStatus === 'expired') {
      const category: AccountFailureCategory = account.bindingType === 'oauth' ? 'token_expired' : 'cookie_invalid';
      return { healthy: false, category, reason: `账号凭证已失效（${category}）` };
    }
    if (account.bindingType === 'oauth' && account.tokenExpiresAt) {
      if (new Date(account.tokenExpiresAt).getTime() <= Date.now()) {
        return { healthy: false, category: 'token_expired', reason: 'OAuth Token 已过期' };
      }
    }
    const minScore = this.configService.get<number>('ACCOUNT_MATRIX_MIN_HEALTH_SCORE', DEFAULT_MIN_HEALTH_SCORE);
    if (account.healthScore < minScore) {
      return { healthy: false, category: 'rate_limited', reason: `健康分过低（${account.healthScore} < ${minScore}，疑似限流）` };
    }
    return { healthy: true, category: null, reason: '' };
  }

  /** Redis 冷却标记（值=失败类别；Redis 异常 fail-open 视为未冷却，与 3.3 口径一致） */
  private async readCooldown(accountId: string): Promise<string | null> {
    if (!this.redis) return null;
    try {
      return await this.redis.get(`${ACCOUNT_COOLDOWN_PREFIX}${accountId}`);
    } catch (err) {
      this.logger.warn(`账号冷却状态查询失败（fail-open）accountId=${accountId}: ${(err as Error).message}`);
      return null;
    }
  }

  private async isCoolingDown(accountId: string): Promise<boolean> {
    return (await this.readCooldown(accountId)) !== null;
  }

  /** 打冷却标记（TTL 按类别；publish_failed 类 TTL=0 不打，防误杀）+ 显式落冷却事件 */
  private async markCooldown(accountId: string, category: AccountFailureCategory): Promise<void> {
    const seconds = ACCOUNT_CATEGORY_COOLDOWN_SECONDS[category] ?? 0;
    if (seconds <= 0) return;
    if (this.redis) {
      try {
        await this.redis.set(`${ACCOUNT_COOLDOWN_PREFIX}${accountId}`, category, 'EX', seconds);
      } catch (err) {
        this.logger.warn(`账号冷却标记写入失败（fail-open）accountId=${accountId}: ${(err as Error).message}`);
      }
    }
    await this.writeEvent(
      'account_primary',
      'cooldown_reassign',
      `账号进入冷却: accountId=${accountId} 类别=${category} 时长=${seconds}s`,
      'triggered',
      accountId,
    );
  }

  /** 全组不健康挂起告警：系统广播 + 任务归属用户（与 3.2 最终失败告警双路口径一致） */
  private async alertSuspended(params: AccountMatrixExecutionParams, reason: string): Promise<void> {
    try {
      await this.notificationService.sendSystemAlert('账号矩阵发布任务挂起', reason);
    } catch (err) {
      this.logger.error(`挂起系统告警发送失败: ${(err as Error).message}`);
    }
    if (params.userId) {
      try {
        await this.notificationService.create(
          params.userId,
          'account_matrix_suspended',
          '发布任务挂起：全组账号不健康',
          reason,
          { recordId: params.recordId, platform: params.platform },
        );
      } catch (err) {
        this.logger.warn(`挂起用户通知发送失败: ${(err as Error).message}`);
      }
    }
  }

  /** 显式兜底事件落库（矩阵通道边界事件由骨架自动落，此处补冷却/挂起明细） */
  private async writeEvent(
    channel: string,
    fallbackChannel: string | null,
    reason: string,
    status: 'triggered' | 'recovered' | 'failed',
    resourceId: string | null,
  ): Promise<void> {
    try {
      await this.fallbackEventRepo.save(
        this.fallbackEventRepo.create({
          layer: FallbackLayer.ACCOUNT_MATRIX,
          channel,
          fallbackChannel,
          reason: reason.slice(0, 500),
          status,
          resourceId,
          traceId: resourceId,
          startedAt: new Date(),
        }),
      );
    } catch (err) {
      this.logger.error(`兜底事件落库失败（不阻断业务）: ${(err as Error).message}`);
    }
  }
}