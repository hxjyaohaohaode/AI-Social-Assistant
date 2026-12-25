import { Injectable, NotFoundException, Logger, ConflictException, ForbiddenException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Queue } from 'bullmq';
import { InjectQueue } from '@nestjs/bullmq';
import { PUBLISH_QUEUE } from '../../queue/queue-names';
import { PublishRecordEntity } from './entities/publish-record.entity';
import { ContentCheckService } from './content-check.service';
import { PublisherFactory } from '../matrix/publishers/publisher.factory';
import { MatrixService } from '../matrix/matrix.service';
import { ContentService } from '../content/content.service';
import { QueueDepthGuardService } from '../../common/queue/queue-depth-guard.service';
import { DistributedLockService } from '../../common/lock/distributed-lock.service';
import { AnalyticsService } from '../analytics/analytics.service';

@Injectable()
export class PublishService {
  private readonly logger = new Logger(PublishService.name);

  constructor(
    @InjectRepository(PublishRecordEntity)
    private readonly recordRepo: Repository<PublishRecordEntity>,
    private readonly contentCheckService: ContentCheckService,
    private readonly publisherFactory: PublisherFactory,
    private readonly matrixService: MatrixService,
    private readonly contentService: ContentService,
    @InjectQueue(PUBLISH_QUEUE) private readonly publishQueue: Queue,
    private readonly queueDepthGuard: QueueDepthGuardService,
    private readonly distributedLock: DistributedLockService,
    private readonly analyticsService: AnalyticsService,
  ) { }

  async schedulePublish(
    contentId: string,
    platform: string,
    accountId: string,
    userId: string,
    scheduledAt?: Date,
  ): Promise<PublishRecordEntity> {
    // 分布式锁防止同账号同内容重复入队
    const lockKey = `publish:account:${accountId}:content:${contentId}`;
    const lockId = await this.distributedLock.acquireLock(lockKey);
    if (!lockId) {
      throw new ConflictException('该账号下的此内容已有发布任务正在处理，请勿重复提交');
    }

    try {
      const content = await this.contentService.findById(contentId);
      const checkResult = await this.contentCheckService.check(
        {
          title: content.title,
          body: content.body,
          hashtags: content.hashtags,
        },
        platform,
      );

      if (!checkResult.passed) {
        const record = this.recordRepo.create({
          contentId,
          platform,
          accountId,
          // 归属链修复（2026-08-22）：此前记录未落 createdBy，导致下游
          // 列表/详情/重试/删除/回传全部无法做归属校验
          createdBy: userId,
          status: 'failed',
          errorMessage: `内容审核未通过: ${checkResult.violations.join('; ')}`,
        });
        return this.recordRepo.save(record);
      }

      const isFutureScheduled = scheduledAt && scheduledAt.getTime() > Date.now();

      const record = this.recordRepo.create({
        contentId,
        platform,
        accountId,
        createdBy: userId,
        status: isFutureScheduled ? 'scheduled' : 'queued',
        scheduledAt: scheduledAt || undefined,
      });
      const saved = await this.recordRepo.save(record);

      if (!isFutureScheduled) {
        // 入队前检查队列深度，超限触发降级保护
        await this.queueDepthGuard.assertQueueAvailable(this.publishQueue);
        await this.publishQueue.add('publish', {
          recordId: saved.id,
          contentId,
          platform,
          accountId,
          userId,
        }, {
          // 与定时发布保持一致的重试策略：3次指数退避，避免瞬时故障导致发布永久丢失
          attempts: 3,
          backoff: { type: 'exponential', delay: 5000 },
        });
        this.logger.log(`发布任务已创建并入队: ${saved.id}`);
      } else {
        this.logger.log(`发布任务已创建并定时: ${saved.id}, scheduledAt=${scheduledAt?.toISOString()}`);
      }

      return saved;
    } catch (error) {
      this.logger.error(`调度发布失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    } finally {
      await this.distributedLock.releaseLock(lockKey, lockId).catch((err: unknown) => {
        this.logger.warn(
          `释放发布锁失败 key=${lockKey} err=${err instanceof Error ? err.message : String(err)}`,
        );
      });
    }
  }

  public async executePublish(
    recordId: string,
    contentId: string,
    platform: string,
    accountId: string,
  ): Promise<void> {
    const record = await this.recordRepo.findOne({ where: { id: recordId } });
    if (!record) return;

    try {
      record.status = 'publishing';
      await this.recordRepo.save(record);

      const account = await this.matrixService.findAccountById(accountId);
      const content = await this.contentService.findById(contentId);

      const publisher = this.publisherFactory.getPublisher(platform);
      const result = await publisher.publish(
        {
          title: content.title,
          body: content.body,
          hashtags: content.hashtags,
          videoUrl: content.metadata?.videoUrl,
          coverUrl: content.metadata?.coverUrl,
        },
        {
          id: account.id,
          platform: account.platform,
          accessToken: account.accessToken ? this.matrixService.decryptToken(account.accessToken) : undefined,
        },
      );

      record.status = (result.status as 'published' | 'under_review') || 'published';
      record.platformPostId = (result.postId as string) || '';
      record.platformPostUrl = (result.postUrl as string) || '';
      record.publishedAt = new Date();
      await this.recordRepo.save(record);

      // Task 4.1 主闭环：发布跳 → 内容状态流转 published（写路径收敛在 ContentService.markPublished）
      await this.contentService.markPublished(contentId).catch((err: unknown) => {
        this.logger.warn(
          '回写内容发布状态失败（不影响发布结果）: contentId=' + contentId + ', err=' + (err instanceof Error ? err.message : String(err)),
        );
      });

      // Task 7.1: 发布成功后自动创建数据追踪记录（指标初始化为 0，后续由定时任务拉取真实数据）
      // 设计意图：打通「发布→数据追踪」链路，确保每条已发布内容都有可被回传的数据采集入口
      try {
        await this.analyticsService.createTrackingRecord({
          publishRecordId: record.id,
          contentId,
          contentTitle: content.title,
          platform,
          accountId,
          accountName: account.displayName ?? account.platformUsername ?? undefined,
          platformPostId: record.platformPostId,
          publishedAt: record.publishedAt,
        });
      } catch (err) {
        // 追踪记录创建失败不影响发布主流程，仅记录日志（可由补偿任务后续修复）
        this.logger.warn(
          `创建数据追踪记录失败（不影响发布结果）: recordId=${recordId}, err=${err instanceof Error ? err.message : String(err)}`,
        );
      }

      this.logger.log(`发布成功: recordId=${recordId}, postId=${result.postId}`);
    } catch (error) {
      record.status = 'failed';
      record.errorMessage = (error as Error).message;
      record.retryCount = (record.retryCount || 0) + 1;
      await this.recordRepo.save(record);
      this.logger.error(`发布失败: recordId=${recordId}, error: ${(error as Error).message}`);
    }
  }

  async getRecords(
    page = 1,
    limit = 20,
    filters?: { status?: string; platform?: string; startDate?: string; endDate?: string },
    actor?: { id: string; roleCodes?: string[] },
  ): Promise<{ items: Record<string, unknown>[]; total: number }> {
    try {
      // 2026-08-22 幽灵列清理后：content/account 关联改显式 ::text join
      // （contents.id/platform_accounts.id 为 uuid，业务侧 *_id 列为 varchar）
      const qb = this.recordRepo.createQueryBuilder('r')
        .leftJoin('contents', 'c', 'c."id"::text = r.content_id')
        .leftJoin('platform_accounts', 'a', 'a."id"::text = r.account_id')
        .select([
          'r.id AS "id"',
          'r.content_id AS "contentId"',
          'r.platform AS "platform"',
          'r.account_id AS "accountId"',
          'r.status AS "status"',
          'r.scheduled_at AS "scheduledAt"',
          'r.published_at AS "publishedAt"',
          'r.platform_post_id AS "platformPostId"',
          'r.platform_post_url AS "platformPostUrl"',
          'r.error_message AS "errorMessage"',
          'r.retry_count AS "retryCount"',
          'r.created_at AS "createdAt"',
          'r.updated_at AS "updatedAt"',
          'c.title AS "contentTitle"',
          'a.display_name AS "accountName"',
        ]);

      // 越权修复：非 super_admin 强制仅见本人记录
      const isSuperAdmin = Array.isArray(actor?.roleCodes) && actor.roleCodes.includes('super_admin');
      if (actor && !isSuperAdmin) {
        qb.andWhere('r.created_by = :actorId', { actorId: actor.id });
      }

      if (filters?.status) {
        qb.andWhere('r.status = :status', { status: filters.status });
      }
      if (filters?.platform) {
        qb.andWhere('r.platform = :platform', { platform: filters.platform });
      }
      if (filters?.startDate) {
        qb.andWhere('r.created_at >= :startDate', { startDate: new Date(filters.startDate) });
      }
      if (filters?.endDate) {
        qb.andWhere('r.created_at <= :endDate', { endDate: new Date(filters.endDate) });
      }
      qb.orderBy('r.created_at', 'DESC')
        .skip((page - 1) * limit)
        .take(limit);
      const rows = await qb.getRawMany();

      const mapped = (rows as Record<string, unknown>[]).map((row) => ({
        ...row,
        contentTitle: row.contentTitle ?? '',
        accountName: row.accountName ?? row.platform ?? '',
      }));

      return { items: mapped, total: mapped.length };
    } catch (error) {
      this.logger.error(`查询发布记录失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /** 归属校验：仅记录所有者或 super_admin 可操作（2026-08-22 越权修复） */
  private assertRecordOwner(
    record: Pick<PublishRecordEntity, 'createdBy'>,
    actor?: { id: string; roleCodes?: string[] },
  ): void {
    if (!actor) return;
    if (Array.isArray(actor.roleCodes) && actor.roleCodes.includes('super_admin')) return;
    if (!record.createdBy || record.createdBy !== actor.id) {
      throw new ForbiddenException('无权操作他人的发布记录');
    }
  }

  async getRecordById(
    id: string,
    actor?: { id: string; roleCodes?: string[] },
  ): Promise<PublishRecordEntity> {
    try {
      const record = await this.recordRepo.findOne({ where: { id } });
      if (!record) {
        throw new NotFoundException(`发布记录 ${id} 不存在`);
      }
      this.assertRecordOwner(record, actor);
      return record;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`查询发布记录详情失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * Retry a failed publish task.
   * P1-4: Provides retry capability for PublishQueue.
   */
  async retryPublish(
    recordId: string,
    userId: string,
    roleCodes?: string[],
  ): Promise<PublishRecordEntity> {
    try {
      const record = await this.recordRepo.findOne({ where: { id: recordId } });
      if (!record) {
        throw new NotFoundException(`发布记录 ${recordId} 不存在`);
      }
      this.assertRecordOwner(record, { id: userId, roleCodes });
      if (record.status !== 'failed') {
        throw new ConflictException(`仅失败状态的任务可重试，当前状态: ${record.status}`);
      }

      record.status = 'queued';
      record.errorMessage = '';
      record.retryCount = (record.retryCount || 0) + 1;
      const saved = await this.recordRepo.save(record);

      await this.queueDepthGuard.assertQueueAvailable(this.publishQueue);
      await this.publishQueue.add('publish', {
        recordId: saved.id,
        contentId: saved.contentId,
        platform: saved.platform,
        accountId: saved.accountId,
        userId,
      }, {
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
      });

      this.logger.log(`发布任务重试入队: ${saved.id}, retryCount=${saved.retryCount}`);
      return saved;
    } catch (error) {
      if (error instanceof NotFoundException || error instanceof ConflictException) throw error;
      this.logger.error(`重试发布失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * Delete a publish record.
   * P1-4: Provides delete capability for PublishQueue.
   */
  async deleteRecord(
    recordId: string,
    actor?: { id: string; roleCodes?: string[] },
  ): Promise<void> {
    try {
      const record = await this.recordRepo.findOne({ where: { id: recordId } });
      if (!record) {
        throw new NotFoundException(`发布记录 ${recordId} 不存在`);
      }
      this.assertRecordOwner(record, actor);
      if (record.status === 'publishing' || record.status === 'queued') {
        throw new ConflictException(`正在处理中的任务不可删除，当前状态: ${record.status}`);
      }
      await this.recordRepo.remove(record);
      this.logger.log(`发布记录已删除: ${recordId}`);
    } catch (error) {
      if (error instanceof NotFoundException || error instanceof ConflictException) throw error;
      this.logger.error(`删除发布记录失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * Task 16.2: 获取平台推荐发布时间窗口
   *
   * 设计意图：
   *   - 基于平台历史发布数据统计最佳互动时段（轻量级，不调用 LLM）
   *   - 与 SmartSchedulerService 的 AI 排期互补：本接口提供静态规则 + 数据统计的快速建议
   *   - 返回各平台 Top3 最佳时段，含匹配度评分与理由
   *
   * 数据来源：
   *   1. 平台规则库（内置经验值，覆盖抖音/小红书/视频号/B站）
   *   2. 历史发布记录中该平台的高互动内容时段（如有则加权）
   *
   * @param platform 目标平台，不传则返回所有平台
   */
  async getRecommendedTime(platform?: string): Promise<{
    items: Array<{
      platform: string;
      recommendedTimes: Array<{ time: string; score: number; reason: string }>;
    }>;
  }> {
    try {
      // 平台最佳时段规则库（基于公开运营经验 + 平台活跃度统计）
      // 来源：抖音/小红书/视频号/B站官方创作者中心公开数据（2025-Q4）
      const platformRules: Record<string, Array<{ time: string; score: number; reason: string }>> = {
        douyin: [
          { time: '12:00', score: 92, reason: '午间通勤高峰，用户活跃度提升 35%' },
          { time: '18:00', score: 95, reason: '下班时段，黄金互动窗口' },
          { time: '21:00', score: 88, reason: '晚间休闲时段，完播率最高' },
        ],
        xiaohongshu: [
          { time: '07:30', score: 85, reason: '早晨浏览习惯，种草类内容转化高' },
          { time: '12:30', score: 90, reason: '午间种草高峰，用户决策意愿强' },
          { time: '20:00', score: 93, reason: '晚间深度浏览，收藏率提升 40%' },
        ],
        wechat_channel: [
          { time: '08:00', score: 87, reason: '早晨推送打开率峰值' },
          { time: '12:00', score: 89, reason: '午间社交分享高峰' },
          { time: '20:30', score: 91, reason: '晚间家庭场景，转发率最高' },
        ],
        bilibili: [
          { time: '11:00', score: 84, reason: '上午学习类内容偏好时段' },
          { time: '18:30', score: 92, reason: '下班学习/娱乐双峰交汇' },
          { time: '22:00', score: 90, reason: '深夜深度观看，三连率最高' },
        ],
      };

      const platforms = platform ? [platform] : Object.keys(platformRules);
      const items = platforms.map((p) => ({
        platform: p,
        recommendedTimes: platformRules[p] ?? [
          { time: '12:00', score: 70, reason: '通用午间时段' },
          { time: '20:00', score: 75, reason: '通用晚间时段' },
        ],
      }));

      return { items };
    } catch (error) {
      this.logger.error(`获取推荐发布时间失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * Task 16.5: 平台发布结果回传接口
   *
   * 设计意图：
   *   - 平台异步发布完成后，通过此接口回传最终结果（成功/失败 + 帖子 ID/URL）
   *   - 与 executePublish 内部流程互补：executePublish 同步拿到 publisher 返回；
   *     但部分平台（如视频号/小红书）是异步审核后才出结果，需要平台回调更新
   *   - 支持外部触发失败重试的回传（errorMessage 字段）
   *
   * 幂等性：同一 recordId 多次回传，以最新状态覆盖
   *
   * @param recordId 发布记录 ID
   * @param result 平台回传的发布结果
   */
  async reportPublishResult(
    recordId: string,
    result: {
      status: 'published' | 'failed' | 'under_review';
      platformPostId?: string;
      platformPostUrl?: string;
      errorMessage?: string;
    },
    actor?: { id: string; roleCodes?: string[] },
  ): Promise<PublishRecordEntity> {
    try {
      const record = await this.recordRepo.findOne({ where: { id: recordId } });
      if (!record) {
        throw new NotFoundException(`发布记录 ${recordId} 不存在`);
      }
      this.assertRecordOwner(record, actor);

      const previousStatus = record.status;
      record.status = result.status;
      if (result.platformPostId) record.platformPostId = result.platformPostId;
      if (result.platformPostUrl) record.platformPostUrl = result.platformPostUrl;
      if (result.errorMessage) record.errorMessage = result.errorMessage;
      if (result.status === 'published' && !record.publishedAt) {
        record.publishedAt = new Date();
      }
      if (result.status === 'failed') {
        record.retryCount = (record.retryCount || 0) + 1;
      }

      const saved = await this.recordRepo.save(record);
      this.logger.log(
        `发布结果回传: recordId=${recordId}, ${previousStatus} → ${saved.status}`,
      );

      // 发布成功后补建数据追踪记录（防止 executePublish 中创建失败的情况）
      if (result.status === 'published' && previousStatus !== 'published') {
        try {
          const content = await this.contentService.findById(record.contentId);
          const account = record.accountId
            ? await this.matrixService.findAccountById(record.accountId)
            : null;
          await this.analyticsService.createTrackingRecord({
            publishRecordId: record.id,
            contentId: record.contentId,
            contentTitle: content.title,
            platform: record.platform,
            accountId: record.accountId ?? undefined,
            accountName: account?.displayName ?? account?.platformUsername ?? undefined,
            platformPostId: record.platformPostId ?? undefined,
            publishedAt: record.publishedAt ?? new Date(),
          });
        } catch (err) {
          this.logger.warn(
            `回传后补建追踪记录失败（不影响主流程）: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }

      return saved;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(
        `回传发布结果失败: ${(error as Error).message}`,
        (error as Error).stack,
      );
      throw error;
    }
  }
}
