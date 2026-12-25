import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, DeepPartial } from 'typeorm';
import { CookieRecordEntity } from '../entities/cookie-record.entity';
import { PublishRecordEntity } from '../entities/publish-record.entity';
import { CalibrationRecordEntity } from '../entities/calibration-record.entity';
import { CookieEventEntity } from '../entities/cookie-event.entity';
import { NotificationService } from '../../notification/notification.service';
import type { WebhookPayload } from '../interfaces/bridge-task.interface';

/**
 * 发布记录更新载荷类型。
 *
 * 设计意图：
 *   - 排除 metadata 字段，避免 TypeORM 的 _QueryDeepPartialEntity
 *     对 Record<string, unknown> 类型的 metadata 字段做深度递归类型推断失败
 *   - metadata 字段如需更新，单独通过 update 调用处理
 */
type PublishUpdatePayload = Omit<DeepPartial<PublishRecordEntity>, 'metadata'>;

/**
 * Webhook 接收与处理服务。
 *
 * 设计意图：
 *   - 接收 Python 子系统通过 HTTP POST 推送的事件回调
 *   - 持久化事件到 cookie_events 表（统一审计入口）
 *   - 根据 event_type 分发到对应处理器，更新业务实体状态
 *   - 严重事件（error/critical）触发系统告警
 *   - 关键事件（如发布成功）触发后续流程（如校准调度）
 *
 * 事件处理策略：
 *   - 持久化失败：抛错让 Webhook 返回 500，Python 端会重试（幂等设计）
 *   - 业务处理失败：记录但不抛错（避免 Python 端无意义重试）
 *   - 幂等性：通过 task_id + event_type 联合去重（在 _checkDuplicate 中实现）
 *
 * 信息时效: 截至 2026-07-27
 */
@Injectable()
export class WebhookReceiverService {
  private readonly logger = new Logger(WebhookReceiverService.name);

  constructor(
    @InjectRepository(CookieRecordEntity)
    private readonly cookieRepo: Repository<CookieRecordEntity>,
    @InjectRepository(PublishRecordEntity)
    private readonly publishRepo: Repository<PublishRecordEntity>,
    @InjectRepository(CalibrationRecordEntity)
    private readonly calibrationRepo: Repository<CalibrationRecordEntity>,
    @InjectRepository(CookieEventEntity)
    private readonly eventRepo: Repository<CookieEventEntity>,
    private readonly notificationService: NotificationService,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * 处理 Webhook 回调。
   */
  async handleWebhook(payload: WebhookPayload): Promise<{ received: boolean; processed: boolean }> {
    this.logger.log(
      `收到 Webhook: type=${payload.event_type} severity=${payload.severity} task=${payload.task_id ?? '-'}`,
    );

    // 1. 幂等去重（同 task_id + event_type + occurred_at 视为重复）
    const isDuplicate = await this._checkDuplicate(payload);
    if (isDuplicate) {
      this.logger.warn(`Webhook 重复，已忽略: task=${payload.task_id} type=${payload.event_type}`);
      return { received: true, processed: false };
    }

    // 2. 持久化事件（统一审计入口）
    await this._persistEvent(payload);

    // 3. 分发到对应处理器（失败不抛错，记录即可）
    try {
      await this._dispatchHandler(payload);
    } catch (err) {
      this.logger.error(
        `Webhook 处理器异常: type=${payload.event_type} error=${(err as Error).message}`,
        (err as Error).stack,
      );
    }

    // 4. 严重事件触发系统告警
    if (payload.severity === 'error' || payload.severity === 'critical') {
      await this._sendAlert(payload);
    }

    return { received: true, processed: true };
  }

  /**
   * 检查 Webhook 是否重复（幂等性保证）。
   */
  private async _checkDuplicate(payload: WebhookPayload): Promise<boolean> {
    if (!payload.task_id) return false;
    const existing = await this.eventRepo.findOne({
      where: {
        taskId: payload.task_id,
        eventType: payload.event_type as CookieEventEntity['eventType'],
        occurredAt: new Date(payload.occurred_at),
      },
      select: ['id'],
    });
    return !!existing;
  }

  /**
   * 持久化事件到 cookie_events 表。
   */
  private async _persistEvent(payload: WebhookPayload): Promise<void> {
    const event = this.eventRepo.create({
      eventType: payload.event_type as CookieEventEntity['eventType'],
      severity: payload.severity,
      platform: payload.platform,
      accountName: payload.account ?? null,
      taskId: payload.task_id ?? null,
      title: payload.title,
      detail: payload.detail,
      metadata: (payload.data as Record<string, unknown>) ?? null,
      occurredAt: new Date(payload.occurred_at),
    });
    await this.eventRepo.save(event);
  }

  /**
   * 根据 event_type 分发到对应处理器。
   */
  private async _dispatchHandler(payload: WebhookPayload): Promise<void> {
    switch (payload.event_type) {
      case 'login_qr_generated':
        await this._handleLoginQrGenerated(payload);
        break;
      case 'login_success':
        await this._handleLoginSuccess(payload);
        break;
      case 'login_failed':
      case 'login_expired':
        await this._handleLoginFailed(payload);
        break;
      case 'cookie_check_valid':
        await this._handleCookieCheckValid(payload);
        break;
      case 'cookie_check_invalid':
        await this._handleCookieCheckInvalid(payload);
        break;
      case 'publish_started':
        await this._handlePublishStarted(payload);
        break;
      case 'publish_success':
        await this._handlePublishSuccess(payload);
        break;
      case 'publish_failed':
      case 'publish_timeout':
        await this._handlePublishFailed(payload);
        break;
      case 'crawl_started':
      case 'crawl_success':
      case 'crawl_failed':
        // 爬取事件仅记录，不更新业务实体
        this.logger.debug(`爬取事件已记录: ${payload.event_type}`);
        break;
      case 'calibration_divergent':
      case 'calibration_both_failed':
        await this._handleCalibrationResult(payload);
        break;
      case 'account_rotated':
        this.logger.warn(`账号轮换触发: ${payload.detail}`);
        break;
      case 'fallback_triggered':
        await this._handleFallbackTriggered(payload);
        break;
      case 'fallback_recovered':
        this.logger.log(`降级恢复: ${payload.detail}`);
        break;
      default:
        this.logger.warn(`未知 Webhook 事件类型: ${payload.event_type}`);
    }
  }

  // -------------------- 事件处理器 --------------------

  private async _handleLoginQrGenerated(payload: WebhookPayload): Promise<void> {
    const data = payload.data as { qr_code_url?: string; expires_at?: string };
    if (!payload.account || !data?.qr_code_url) return;

    await this.cookieRepo.update(
      { platform: payload.platform, accountName: payload.account },
      {
        qrCodeImageUrl: data.qr_code_url,
        expiresAt: data.expires_at ? new Date(data.expires_at) : null,
        status: 'unknown',
      },
    );
  }

  private async _handleLoginSuccess(payload: WebhookPayload): Promise<void> {
    if (!payload.account) return;
    await this.cookieRepo.update(
      { platform: payload.platform, accountName: payload.account },
      {
        status: 'valid',
        lastCheckAt: new Date(),
        lastCheckError: null,
        failCount: 0,
        qrCodeImageUrl: null,
      },
    );
  }

  private async _handleLoginFailed(payload: WebhookPayload): Promise<void> {
    if (!payload.account) return;
    await this.cookieRepo.increment(
      { platform: payload.platform, accountName: payload.account },
      'failCount',
      1,
    );
    await this.cookieRepo.update(
      { platform: payload.platform, accountName: payload.account },
      {
        status: 'invalid',
        lastCheckError: payload.detail,
        lastCheckAt: new Date(),
      },
    );
  }

  private async _handleCookieCheckValid(payload: WebhookPayload): Promise<void> {
    if (!payload.account) return;
    await this.cookieRepo.update(
      { platform: payload.platform, accountName: payload.account },
      {
        status: 'valid',
        lastCheckAt: new Date(),
        lastCheckError: null,
        failCount: 0,
      },
    );
  }

  private async _handleCookieCheckInvalid(payload: WebhookPayload): Promise<void> {
    if (!payload.account) return;
    await this.cookieRepo.increment(
      { platform: payload.platform, accountName: payload.account },
      'failCount',
      1,
    );
    await this.cookieRepo.update(
      { platform: payload.platform, accountName: payload.account },
      {
        status: 'invalid',
        lastCheckAt: new Date(),
        lastCheckError: payload.detail,
      },
    );
  }

  private async _handlePublishStarted(payload: WebhookPayload): Promise<void> {
    if (!payload.task_id) return;
    await this.publishRepo.update(
      { taskId: payload.task_id },
      { status: 'running' },
    );
  }

  private async _handlePublishSuccess(payload: WebhookPayload): Promise<void> {
    if (!payload.task_id) return;
    const data = payload.data as {
      platform_content_id?: string;
      platform_content_url?: string;
      duration_ms?: number;
      publish_source?: string;
    };

    const updatePayload: PublishUpdatePayload = {
      status: 'success',
      publishedAt: new Date(payload.occurred_at),
    };

    if (data?.platform_content_id) {
      updatePayload.platformContentId = data.platform_content_id;
    }
    if (data?.platform_content_url) {
      updatePayload.platformContentUrl = data.platform_content_url;
    }
    if (data?.duration_ms !== undefined) {
      updatePayload.durationMs = data.duration_ms;
    }
    if (data?.publish_source === 'cookie') {
      updatePayload.publishSource = 'cookie';
      updatePayload.cookieResult = {
        success: true,
        platformContentId: data.platform_content_id,
        durationMs: data.duration_ms,
      };
    } else if (data?.publish_source === 'oauth') {
      updatePayload.oauthResult = {
        success: true,
        platformContentId: data.platform_content_id,
        durationMs: data.duration_ms,
      };
    }

    await this.publishRepo.update({ taskId: payload.task_id }, updatePayload);

    // 发布成功后：触发 24h 高频校准调度（由 Scheduler 模块负责）
    this.logger.log(`发布成功，已记录 taskId=${payload.task_id}`);
  }

  private async _handlePublishFailed(payload: WebhookPayload): Promise<void> {
    if (!payload.task_id) return;
    const data = payload.data as {
      error_message?: string;
      publish_source?: string;
      duration_ms?: number;
    };

    const updatePayload: PublishUpdatePayload = {
      status: payload.event_type === 'publish_timeout' ? 'timeout' : 'failed',
      errorMessage: data?.error_message ?? payload.detail,
    };

    if (data?.publish_source === 'cookie') {
      updatePayload.cookieResult = {
        success: false,
        error: data?.error_message ?? payload.detail,
        durationMs: data?.duration_ms,
      };
    } else if (data?.publish_source === 'oauth') {
      updatePayload.oauthResult = {
        success: false,
        error: data?.error_message ?? payload.detail,
        durationMs: data?.duration_ms,
      };
    }

    await this.publishRepo.update({ taskId: payload.task_id }, updatePayload);
  }

  private async _handleCalibrationResult(payload: WebhookPayload): Promise<void> {
    const data = payload.data as {
      publish_record_id?: string;
      oauth_data?: Record<string, number>;
      cookie_data?: Record<string, number>;
      diff_details?: Record<string, { oauth: number; cookie: number; diff_pct: number }>;
      max_diff_pct?: number;
      diff_threshold?: number;
      duration_ms?: number;
    };

    if (!data?.publish_record_id) return;

    const status: CalibrationRecordEntity['status'] =
      payload.event_type === 'calibration_divergent' ? 'divergent' : 'both_failed';

    const calibration = this.calibrationRepo.create({
      publishRecordId: data.publish_record_id,
      platform: payload.platform,
      accountName: payload.account ?? '',
      status,
      oauthData: data.oauth_data ?? null,
      cookieData: data.cookie_data ?? null,
      diffDetails: data.diff_details ?? null,
      maxDiffPct: data.max_diff_pct ?? 0,
      diffThreshold: data.diff_threshold ?? 20,
      alertTriggered: payload.severity === 'critical' || payload.severity === 'error',
      durationMs: data.duration_ms ?? null,
      errorMessage: status === 'both_failed' ? payload.detail : null,
      calibratedAt: new Date(payload.occurred_at),
    });

    await this.calibrationRepo.save(calibration);
  }

  private async _handleFallbackTriggered(payload: WebhookPayload): Promise<void> {
    // 降级触发：更新对应发布记录的 publish_source
    const data = payload.data as { task_id?: string; reason?: string };
    if (data?.task_id) {
      await this.publishRepo.update(
        { taskId: data.task_id },
        {
          publishSource: 'cookie',
          status: 'retrying',
        },
      );
    }
    this.logger.warn(`降级触发: task=${data?.task_id ?? '-'} reason=${data?.reason ?? '-'}`);
  }

  /**
   * 发送系统告警（severity=error/critical）。
   */
  private async _sendAlert(payload: WebhookPayload): Promise<void> {
    try {
      const title = `[Cookie 子系统-${payload.severity}] ${payload.title}`;
      const body = `平台: ${payload.platform}\n账号: ${payload.account ?? '-'}\n任务: ${payload.task_id ?? '-'}\n详情: ${payload.detail}\n时间: ${payload.occurred_at}`;
      await this.notificationService.sendSystemAlert(title, body);
    } catch (err) {
      this.logger.error(`告警发送失败: ${(err as Error).message}`);
    }
  }
}
