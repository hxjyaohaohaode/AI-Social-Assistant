/**
 * PublishRetryProcessor — 发布重发队列消费者（deep-harden-fallback-matrix Task 3.2 + 3.4）
 *
 * 职责（PUBLISH_CHANNEL 层兜底链最后一步的异步承接）：
 *   1. 消费 publish-retry 队列（全部同步发布通道失败后由 PublishFallbackService 入队）
 *   2. 每次重试重走完整兜底链（oauth_api → cookie_bridge → python_spawn），
 *      但 allowQueueFallback=false 防止再次入队形成循环（矩阵对缺失执行器自动 skip）
 *   3. BullMQ 指数退避（attempts=3，10s/20s/40s，入队时配置）
 *   4. 最终失败（attempts 耗尽）：发布记录明确 failed + 原因，并经
 *      NotificationService 双路告警（系统广播 sendSystemAlert + 任务归属用户通知 create）
 *
 * Task 3.4 改造：重试路径同样包进 ACCOUNT_MATRIX 层矩阵——重试时绑定账号可能已
 * 不健康（或触发风控进入冷却），矩阵自动改派组内健康账号 / 切换代理 / 全组不健康挂起。
 *
 * 状态语义（禁止假成功）：
 *   - 重试成功 → published/under_review + postId
 *   - 挂起（全组不健康）→ pending + 原因（告警已由矩阵发出，不 throw 不再退避）
 *   - 非最终失败 → 记录保持 queued（等待 BullMQ 下一次退避重试）+ throw 触发重试
 *   - 最终失败 → failed + errorMessage（全链失败明细）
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
import { AccountMatrixFallbackService } from '../../modules/matrix/services/account-matrix-fallback.service';
import { NotificationService } from '../../modules/notification/notification.service';
import { NotificationGateway } from '../../modules/notification/notification.gateway';
import { PUBLISH_RETRY_QUEUE } from '../queue-names';
import { PublishFallbackService } from '../publish-fallback.service';

interface PublishRetryJobData {
  recordId: string;
  contentId: string;
  platform: string;
  accountId: string;
  userId: string;
}

@Processor(PUBLISH_RETRY_QUEUE)
export class PublishRetryProcessor extends WorkerHost {
  private readonly logger = new Logger(PublishRetryProcessor.name);

  constructor(
    @InjectRepository(PublishRecordEntity)
    private readonly recordRepo: Repository<PublishRecordEntity>,
    private readonly contentService: ContentService,
    private readonly publishFallback: PublishFallbackService,
    private readonly accountMatrixFallback: AccountMatrixFallbackService,
    private readonly notificationService: NotificationService,
    private readonly notificationGateway: NotificationGateway,
  ) {
    super();
  }

  async process(job: Job<Record<string, unknown>>): Promise<Record<string, unknown>> {
    const data = job.data as unknown as PublishRetryJobData;
    const { recordId, contentId, platform, accountId, userId } = data;
    this.logger.log(
      `处理发布重试任务: recordId=${recordId}, attempt=${job.attemptsStarted}/${job.opts.attempts ?? 3}`,
    );

    const record = await this.recordRepo.findOne({ where: { id: recordId } });
    if (!record) {
      // 发布记录已被删除：无状态可落，静默完成（非假成功，记录不存在）
      return { skipped: true, reason: `发布记录 ${recordId} 不存在` };
    }

    // Task 5.1 幂等重入防御：记录已达发布终态（published/under_review）时直接跳过，
    // 防 BullMQ stalled job 重投递/人工误投递导致同一内容二次发布到平台
    if (record.status === 'published' || record.status === 'under_review') {
      this.logger.warn(`发布记录 ${recordId} 已达终态 ${record.status}，幂等跳过重发`);
      return { skipped: true, reason: `发布记录 ${recordId} 已 ${record.status}，拒绝重复发布` };
    }

    record.status = 'publishing';
    await this.recordRepo.save(record);

    const content = await this.contentService.findById(contentId);

    // Task 3.4：重试路径同样包进 ACCOUNT_MATRIX 矩阵（绑定账号可能已不健康/冷却中）
    const accountOutcome = await this.accountMatrixFallback.executePublishWithAccountFallback(
      { recordId, platform, accountId, userId },
      (account) =>
        this.publishFallback.executePublishWithFallback(
          {
            recordId,
            contentId,
            platform,
            accountId: account.id,
            userId,
            content: content as unknown as Record<string, unknown>,
            account: account as unknown as Record<string, unknown>,
          },
          { allowQueueFallback: false },
        ),
    );

    // 全组不健康：挂起（pending + 原因；告警已由矩阵发出），不再退避重试
    if (accountOutcome.suspended) {
      record.status = 'pending';
      record.errorMessage = `账号矩阵全组不健康，重试挂起: ${accountOutcome.suspendReason}`;
      await this.recordRepo.save(record);
      this.pushResult(userId, {
        type: 'publish_result',
        recordId: record.id,
        status: 'pending',
        contentTitle: content.title ?? '',
        platform: record.platform,
        accountName: record.accountId ?? '',
        suspended: true,
        errorMessage: record.errorMessage,
      });
      this.logger.warn(`发布重试挂起（全组账号不健康）: recordId=${recordId}`);
      return { suspended: true, recordId: record.id };
    }

    const outcome = accountOutcome.outcome;
    // 执行器约定：内层成功才返回（内层失败已抛错交矩阵降级）
    const inner = outcome.success ? outcome.value?.inner : undefined;
    if (inner?.success && inner.value && inner.value.status !== 'queued') {
      const accountName = outcome.value?.account.displayName ?? record.accountId ?? '';
      return await this.finalizeRetrySuccess(record, userId, inner.value, content.title ?? '', accountName);
    }
    if (outcome.success) {
      // allowQueueFallback=false 下不应出现 queued 承接，防御性拒绝假成功
      this.logger.error(`重试链路意外返回 queued 承接，按失败处理: recordId=${recordId}`);
    }
    return await this.handleRetryFailure(
      job,
      record,
      outcome.error?.message ?? '发布重试失败（账号矩阵与发布通道均未返回明细）',
      content.title ?? '',
    );
  }

  /** 重试成功：落库 + 用户通知（降级/改派信息写入 errorMessage 供审计） */
  private async finalizeRetrySuccess(
    record: PublishRecordEntity,
    userId: string,
    value: {
      status: 'published' | 'under_review' | 'queued';
      postId?: string;
      postUrl?: string;
      publishSource: string;
      message?: string;
    },
    contentTitle: string,
    accountName: string,
  ): Promise<Record<string, unknown>> {
    record.status = value.status === 'under_review' ? 'under_review' : 'published';
    record.platformPostId = value.postId ?? '';
    record.platformPostUrl = value.postUrl ?? '';
    record.publishedAt = new Date();
    record.errorMessage = `重发队列退避重试成功，最终通道=${value.publishSource}${
      accountName ? `，账号=${accountName}` : ''
    }`;
    await this.recordRepo.save(record);

    this.pushResult(userId, {
      type: 'publish_result',
      recordId: record.id,
      status: record.status,
      contentTitle,
      platform: record.platform,
      accountName,
      retrySucceeded: true,
      channel: value.publishSource,
    });
    this.logger.log(`发布重试成功: recordId=${record.id}, channel=${value.publishSource}`);
    return { postId: record.platformPostId, postUrl: record.platformPostUrl, channel: value.publishSource };
  }

  /** 重试失败：非最终保持 queued + throw 触发退避；最终失败 failed + 双路告警 */
  private async handleRetryFailure(
    job: Job<Record<string, unknown>>,
    record: PublishRecordEntity,
    outcomeError: string,
    contentTitle: string,
  ): Promise<Record<string, unknown>> {
    const attempts = (job.opts.attempts as number) ?? 3;
    const isFinalAttempt = job.attemptsStarted >= attempts;
    const reason = `${outcomeError}（重发队列 attempt=${job.attemptsStarted}/${attempts}）`;

    record.retryCount = (record.retryCount || 0) + 1;

    if (!isFinalAttempt) {
      record.status = 'queued';
      record.errorMessage = reason;
      await this.recordRepo.save(record);
      throw new Error(reason);
    }

    record.status = 'failed';
    record.errorMessage = reason;
    await this.recordRepo.save(record);

    // 双路告警：系统广播 + 任务归属用户
    await this.notificationService.sendSystemAlert(
      '发布重发队列最终失败',
      `发布记录 ${record.id}（${record.platform}）经全部通道与重发队列退避重试后仍失败：${reason}`,
    );
    try {
      if (record.createdBy) {
        await this.notificationService.create(
          record.createdBy,
          'publish_retry_failed',
          '发布最终失败',
          `内容「${contentTitle}」经全部兜底通道与重发队列重试后仍失败：${reason}`,
          { recordId: record.id, platform: record.platform },
        );
      }
    } catch (err) {
      this.logger.warn(`发送最终失败用户通知异常（不影响状态落库）: ${(err as Error).message}`);
    }

    this.pushResult(record.createdBy ?? '', {
      type: 'publish_result',
      recordId: record.id,
      status: 'failed',
      contentTitle,
      platform: record.platform,
      accountName: record.accountId ?? '',
      errorMessage: reason,
      finalFailed: true,
    });
    this.logger.error(`发布重试最终失败: recordId=${record.id}, reason=${reason}`);
    // attempts 已耗尽，返回完成态（BullMQ 层无需再标记重试）
    return { finalFailed: true, recordId: record.id, error: reason };
  }

  private pushResult(userId: string, data: Record<string, unknown>): void {
    try {
      if (userId) {
        this.notificationGateway.sendToUser(userId, 'publish:result', data);
      }
    } catch (error) {
      this.logger.warn(`推送发布重试结果失败: ${(error as Error).message}`);
    }
  }
}
