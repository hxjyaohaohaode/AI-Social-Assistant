/**
 * 发布队列消费者（PUBLISH_QUEUE）。
 *
 * Task 3.2 改造（deep-harden-fallback-matrix）：OAuth 主轨发布执行统一走
 * PublishFallbackService → FallbackMatrixService（PUBLISH_CHANNEL 层）：
 * oauth_api → cookie_bridge → python_spawn → republish_queue。
 *
 * Task 3.4 改造：账号选择包进 ACCOUNT_MATRIX 层矩阵（外层）：
 * account_primary → group_healthy_substitute → proxy_pool → cooldown_reassign
 *   - 执行前检查绑定账号健康态（Cookie 失效/OAuth 过期/限流/封禁/冷却中），
 *     不健康自动改派组内健康账号（健康分排序），原账号进 Redis 冷却
 *   - 发布返回风控类错误 → proxy-manager 切换代理重试一次
 *   - 全组不健康 → 记录置 pending（挂起 + 原因）+ 告警，禁止假成功
 *   - 双轨决策（OAuth 主轨 / Cookie 主轨）移入矩阵执行器闭包：无论哪条轨道，
 *     账号均由矩阵选定，内层 PUBLISH_CHANNEL 链用选定账号执行
 *
 * 信息时效：截至 2026-08-14
 */
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PublishRecordEntity } from '../../modules/publish/entities/publish-record.entity';
import { ContentService } from '../../modules/content/content.service';
import { PlatformAccountEntity } from '../../modules/matrix/entities/platform-account.entity';
import { AccountMatrixFallbackService } from '../../modules/matrix/services/account-matrix-fallback.service';
import { NotificationGateway } from '../../modules/notification/notification.gateway';
import { PUBLISH_QUEUE } from '../queue-names';
import { TaskDispatcherService } from '../../modules/cookie-bridge/services/task-dispatcher.service';
import { FallbackStrategyService } from '../../modules/cookie-bridge/services/fallback-strategy.service';
import { PublishFallbackService, PublishFallbackValue } from '../publish-fallback.service';
import type { FallbackOutcome } from '../../common/fallback/fallback-matrix.service';

@Processor(PUBLISH_QUEUE)
export class PublishProcessor extends WorkerHost {
  private readonly logger = new Logger(PublishProcessor.name);

  constructor(
    @InjectRepository(PublishRecordEntity)
    private readonly recordRepo: Repository<PublishRecordEntity>,
    private readonly contentService: ContentService,
    private readonly notificationGateway: NotificationGateway,
    private readonly taskDispatcher: TaskDispatcherService,
    private readonly fallbackStrategy: FallbackStrategyService,
    private readonly publishFallback: PublishFallbackService,
    private readonly accountMatrixFallback: AccountMatrixFallbackService,
  ) {
    super();
  }

  async process(job: Job<Record<string, unknown>>): Promise<Record<string, unknown>> {
    const { recordId, contentId, platform, accountId, userId } = job.data;
    this.logger.log(`处理发布任务: recordId=${recordId}, attempt=${job.attemptsStarted}, platform=${platform}`);

    try {
      const record = await this.recordRepo.findOne({ where: { id: recordId as string } });
      if (!record) {
        throw new Error(`发布记录 ${recordId} 不存在`);
      }
      // Task 5.1 幂等重入防御（与 PublishRetryProcessor 同型）：已达发布终态的记录
      // 不再次置 publishing 重发，防 stalled job 重投递导致二次发布
      if (record.status === 'published' || record.status === 'under_review') {
        this.logger.warn(`发布记录 ${recordId} 已达终态 ${record.status}，幂等跳过发布`);
        return { skipped: true, reason: `发布记录 ${recordId} 已 ${record.status}，拒绝重复发布` };
      }

      record.status = 'publishing';
      await this.recordRepo.save(record);
      const content = await this.contentService.findById(contentId as string);
      const contentData = content as unknown as {
        title: string;
        body?: string;
        videoPath?: string;
        hashtags?: string[];
      };

      // ============================================================
      // Task 3.4：账号选择包进 ACCOUNT_MATRIX 矩阵（外层账号矩阵，
      // 内层 PUBLISH_CHANNEL 发布链由执行器闭包承载）
      // ============================================================
      const accountOutcome = await this.accountMatrixFallback.executePublishWithAccountFallback(
        {
          recordId: record.id,
          platform: platform as string,
          accountId: accountId as string,
          userId: userId as string,
        },
        (account) =>
          this.publishWithSelectedAccount(
            record,
            content,
            account,
            userId as string,
            contentId as string,
            platform as string,
          ),
      );

      // 全组不健康：任务挂起（pending + 原因 + 告警已由矩阵发出），禁止假成功；
      // 不 throw——账号未恢复前 BullMQ 退避重试无意义，待账号健康后重新触发
      if (accountOutcome.suspended) {
        record.status = 'pending';
        record.errorMessage = `账号矩阵全组不健康，任务挂起: ${accountOutcome.suspendReason}`;
        await this.recordRepo.save(record);

        this.pushPublishResult(userId as string, {
          type: 'publish_result',
          recordId: record.id,
          status: 'pending',
          contentTitle: contentData.title || '',
          platform: record.platform,
          accountName: accountId as string,
          suspended: true,
          errorMessage: record.errorMessage,
        });
        this.logger.warn(`发布任务挂起（全组账号不健康）: recordId=${recordId}`);
        return { suspended: true, recordId: record.id };
      }

      const outcome = accountOutcome.outcome;
      // 执行器约定：内层成功才返回（内层失败已抛错交矩阵降级），此处 inner 必为成功态
      const inner = outcome.success ? outcome.value?.inner : undefined;

      // 1. 同步通道（oauth/cookie/spawn/改派账号）成功承接
      if (inner?.success && inner.value && inner.value.status !== 'queued') {
        record.status = inner.value.status === 'under_review' ? 'under_review' : 'published';
        record.platformPostId = inner.value.postId ?? '';
        record.platformPostUrl = inner.value.postUrl ?? '';
        record.publishedAt = new Date();
        const channelNote = inner.degraded
          ? `主链路 oauth_api 失败，由兜底通道 ${inner.channel} 承接发布`
          : inner.value.message ?? '';
        const reassignNote =
          outcome.value?.account.reassigned && outcome.degraded
            ? `；账号矩阵改派至 ${outcome.value.account.displayName}（通道 ${outcome.channel}）`
            : '';
        record.errorMessage = `${channelNote}${reassignNote}`;
        await this.recordRepo.save(record);

        this.pushPublishResult(userId as string, {
          type: 'publish_result',
          recordId: record.id,
          status: record.status,
          contentTitle: contentData.title || '',
          platform: record.platform,
          accountName: outcome.value?.account.displayName || '',
          fallbackUsed: inner.degraded || outcome.degraded,
          channel: inner.channel,
          accountReassigned: outcome.value?.account.reassigned ?? false,
        });

        this.logger.log(
          `发布成功: recordId=${recordId}, postId=${record.platformPostId}, channel=${inner.channel}` +
            `${inner.degraded ? '（发布通道降级）' : ''}` +
            `${outcome.degraded ? `（账号矩阵通道 ${outcome.channel}）` : ''}`,
        );
        return {
          postId: record.platformPostId,
          postUrl: record.platformPostUrl,
          channel: inner.channel,
          degraded: inner.degraded,
          accountChannel: outcome.channel,
        };
      }

      // 2. 重发队列承接：job 本轮完成，最终结果由 PublishRetryProcessor 异步落库
      if (inner?.success) {
        record.status = 'queued';
        record.errorMessage =
          '全部同步发布通道（oauth_api/cookie_bridge/python_spawn）失败，已入重发队列（publish-retry）等待指数退避重试';
        await this.recordRepo.save(record);

        this.pushPublishResult(userId as string, {
          type: 'publish_result',
          recordId: record.id,
          status: 'queued',
          contentTitle: contentData.title || '',
          platform: record.platform,
          accountName: outcome.value?.account.displayName || '',
          retryQueued: true,
        });

        this.logger.warn(`发布全链失败已入重发队列: recordId=${recordId}`);
        return { retryQueued: true, recordId: record.id };
      }

      // 3. 全链失败（含 republish_queue 入队失败）：明确 failed/queued + 原因，禁止假成功
      const attempts = (job.opts.attempts as number) ?? 3;
      const isLastAttempt = job.attemptsStarted >= attempts;
      const failReason =
        outcome.error?.message ?? '发布全链失败（账号矩阵与发布通道均未返回明细）';

      record.retryCount = (record.retryCount || 0) + 1;
      record.errorMessage = failReason;
      record.status = isLastAttempt ? 'failed' : 'queued';
      await this.recordRepo.save(record);

      if (isLastAttempt) {
        this.pushPublishResult(userId as string, {
          type: 'publish_result',
          recordId: record.id,
          status: 'failed',
          contentTitle: contentData.title || '',
          platform: record.platform,
          accountName: accountId as string,
          errorMessage: failReason,
        });
      }
      throw new Error(failReason);
    } catch (error) {
      // 矩阵挂起/基础设施异常路径：保持失败语义（record 状态由各分支自行落库）
      this.logger.error(`发布任务失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 矩阵执行器：用矩阵选定账号执行发布（双轨决策在闭包内，Task 3.4 起双轨均被账号矩阵包裹）。
   *
   *   - OAuth 支持平台 → PUBLISH_CHANNEL 兜底矩阵（oauth_api 主链路 + 三层兜底）
   *   - OAuth 不支持平台（视频号等）→ Cookie 主轨（能力缺口确定性决策，非故障降级）
   *
   * 返回内层 outcome；Cookie 主轨失败/无 postId 抛错（交 ACCOUNT_MATRIX 矩阵降级改派）。
   */
  private async publishWithSelectedAccount(
    record: PublishRecordEntity,
    content: unknown,
    account: PlatformAccountEntity,
    userId: string,
    contentId: string,
    platform: string,
  ): Promise<FallbackOutcome<PublishFallbackValue>> {
    const contentData = content as unknown as {
      title: string;
      body?: string;
      videoPath?: string;
      videoUrl?: string;
      hashtags?: string[];
    };

    const useCookieDirectly = this.fallbackStrategy.shouldUseCookieDirectly(platform, 'publish');
    if (!useCookieDirectly) {
      return this.publishFallback.executePublishWithFallback({
        recordId: record.id,
        contentId,
        platform,
        accountId: account.id,
        userId,
        content: content as unknown as Record<string, unknown>,
        account: account as unknown as Record<string, unknown>,
      });
    }

    // === Cookie 主轨（不经 PUBLISH_CHANNEL 矩阵；账号矩阵包裹获得改派/挂起能力） ===
    this.logger.log(`双轨决策: platform=${platform} OAuth不支持发布，直接走Cookie主链路`);
    const cookieResult = await this.taskDispatcher.dispatchPublishTask({
      platform: platform as 'douyin' | 'xiaohongshu' | 'wechat_channel',
      account: account.platformUsername || account.displayName || account.id,
      videoPath: contentData.videoPath || contentData.videoUrl || '',
      title: contentData.title,
      tags: contentData.hashtags,
      contentId,
      platformAccountId: account.id,
      forceSource: 'cookie_only', // 标记为 Cookie 主轨（非降级）
    });

    // dispatchPublishTask 失败不抛错（内部 catch 返回结果），显式判定防假成功（对齐 3.2 口径）
    if (!cookieResult.success || !cookieResult.data?.success) {
      throw new Error(
        `Cookie 主轨发布失败: ${cookieResult.error ?? cookieResult.data?.error_message ?? 'unknown'}`,
      );
    }
    return {
      success: true,
      channel: 'cookie_bridge',
      degraded: false,
      value: {
        status: 'published',
        postId: cookieResult.data.platform_content_id ?? '',
        postUrl: cookieResult.data.platform_content_url ?? '',
        publishSource: 'cookie_bridge',
        message: 'Cookie 主轨发布成功（OAuth 不支持该平台）',
      },
      traces: [],
      totalDurationMs: 0,
    };
  }

  private pushPublishResult(userId: string, data: Record<string, unknown>): void {
    try {
      this.notificationGateway.sendToUser(userId, 'publish:result', data);
    } catch (error) {
      this.logger.warn(`推送发布结果失败: ${(error as Error).message}`);
    }
  }
}
