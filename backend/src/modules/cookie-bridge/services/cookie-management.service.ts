import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, MoreThanOrEqual } from 'typeorm';
import { CookieRecordEntity, CookieStatus } from '../entities/cookie-record.entity';
import { CookieEventEntity, CookieEventType, EventSeverity } from '../entities/cookie-event.entity';
import { CalibrationRecordEntity, CalibrationStatus } from '../entities/calibration-record.entity';
import { PublishRecordEntity } from '../entities/publish-record.entity';
import { HttpClientService } from './http-client.service';

/**
 * Cookie 桥接层管理服务 — 只读查询 + 状态管理操作。
 *
 * 设计意图：
 *   - 与 TaskDispatcherService 分离：本服务专注查询/管理，避免 dispatcher 过于膨胀
 *   - 提供前端管理界面所需的全部查询能力（Cookie 列表/事件日志/校准记录/指标汇总）
 *   - 提供 Cookie 注销操作（清除失效会话）
 *   - 所有查询方法支持分页 + 过滤，且默认按业务时间倒序
 *
 * 与 TaskDispatcherService 的边界：
 *   - TaskDispatcherService：写入侧（dispatch 任务、记录事件）
 *   - CookieManagementService：读取侧 + 状态变更（list/get/delete/logout）
 *
 * 信息时效: 截至 2026-07-27
 */
@Injectable()
export class CookieManagementService {
  private readonly logger = new Logger(CookieManagementService.name);

  constructor(
    @InjectRepository(CookieRecordEntity)
    private readonly cookieRepo: Repository<CookieRecordEntity>,
    @InjectRepository(CookieEventEntity)
    private readonly eventRepo: Repository<CookieEventEntity>,
    @InjectRepository(CalibrationRecordEntity)
    private readonly calibrationRepo: Repository<CalibrationRecordEntity>,
    @InjectRepository(PublishRecordEntity)
    private readonly publishRepo: Repository<PublishRecordEntity>,
    private readonly httpClient: HttpClientService,
  ) {}

  // -------------------- Cookie 记录查询 --------------------

  /**
   * 分页查询 Cookie 记录。
   *
   * 过滤维度：平台 / 账号名 / 状态 / 关键词模糊匹配。
   * 排序：默认 lastCheckAt DESC（最近检测在前），可指定 createdAt / expiresAt。
   *
   * 实现说明：统一走 QueryBuilder，避免 keyword 与非 keyword 路径分裂。
   */
  async listCookies(params: {
    page?: number;
    pageSize?: number;
    platform?: 'douyin' | 'xiaohongshu' | 'wechat_channel';
    status?: CookieStatus;
    keyword?: string;
    orderBy?: 'lastCheckAt' | 'createdAt' | 'expiresAt';
  }): Promise<{ items: CookieRecordEntity[]; total: number; page: number; pageSize: number }> {
    const page = Math.max(1, params.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 20));

    const qb = this.cookieRepo.createQueryBuilder('c');
    if (params.platform) qb.andWhere('c.platform = :platform', { platform: params.platform });
    if (params.status) qb.andWhere('c.status = :status', { status: params.status });
    if (params.keyword) {
      qb.andWhere('(c.account_name LIKE :kw OR c.platform_account_id LIKE :kw)', {
        kw: `%${params.keyword}%`,
      });
    }
    qb.orderBy(`c.${params.orderBy ?? 'lastCheckAt'}`, 'DESC');
    qb.skip((page - 1) * pageSize).take(pageSize);

    const [items, total] = await qb.getManyAndCount();
    return { items, total, page, pageSize };
  }

  /**
   * 获取 Cookie 记录详情。
   */
  async getCookie(id: string): Promise<CookieRecordEntity> {
    const cookie = await this.cookieRepo.findOne({ where: { id } });
    if (!cookie) {
      throw new NotFoundException(`Cookie 记录 ${id} 不存在`);
    }
    return cookie;
  }

  /**
   * 删除 Cookie 记录（清除失效会话）。
   *
   * 注意：仅删除本地数据库记录，不主动通知 Python 子系统删除 cookie 文件。
   * Python 子系统通过定期同步检测 orphan cookies 自动清理。
   */
  async deleteCookie(id: string): Promise<{ deleted: boolean; id: string }> {
    const cookie = await this.cookieRepo.findOne({ where: { id } });
    if (!cookie) {
      throw new NotFoundException(`Cookie 记录 ${id} 不存在`);
    }
    await this.cookieRepo.delete({ id });

    // 记录事件
    await this.eventRepo.save({
      eventType: 'login_expired' as CookieEventType,
      severity: 'info' as EventSeverity,
      platform: cookie.platform,
      accountName: cookie.accountName,
      title: 'Cookie 记录已删除',
      detail: `管理员手动删除 Cookie 记录 id=${id}`,
      occurredAt: new Date(),
    });

    this.logger.log(`Cookie 记录已删除: id=${id} platform=${cookie.platform} account=${cookie.accountName}`);
    return { deleted: true, id };
  }

  /**
   * 注销 Cookie（标记为失效，不删除记录）。
   *
   * 用于用户主动登出场景，保留记录用于审计。
   */
  async logoutCookie(id: string): Promise<{ loggedOut: boolean; id: string }> {
    const cookie = await this.cookieRepo.findOne({ where: { id } });
    if (!cookie) {
      throw new NotFoundException(`Cookie 记录 ${id} 不存在`);
    }

    cookie.status = 'invalid' as CookieStatus;
    cookie.lastCheckAt = new Date();
    await this.cookieRepo.save(cookie);

    await this.eventRepo.save({
      eventType: 'login_expired' as CookieEventType,
      severity: 'info' as EventSeverity,
      platform: cookie.platform,
      accountName: cookie.accountName,
      title: 'Cookie 已主动注销',
      detail: `用户主动注销 Cookie，id=${id}`,
      occurredAt: new Date(),
    });

    return { loggedOut: true, id };
  }

  // -------------------- 事件日志查询 --------------------

  /**
   * 分页查询事件日志。
   *
   * 过滤维度：事件类型 / 严重级别 / 平台 / 账号 / 时间范围。
   * 排序：occurredAt DESC（业务时间倒序）。
   */
  async listEvents(params: {
    page?: number;
    pageSize?: number;
    eventType?: CookieEventType;
    severity?: EventSeverity;
    platform?: 'douyin' | 'xiaohongshu' | 'wechat_channel';
    accountName?: string;
    taskId?: string;
    startTime?: Date;
    endTime?: Date;
  }): Promise<{ items: CookieEventEntity[]; total: number; page: number; pageSize: number }> {
    const page = Math.max(1, params.page ?? 1);
    const pageSize = Math.min(200, Math.max(1, params.pageSize ?? 50));

    const qb = this.eventRepo.createQueryBuilder('e');

    if (params.eventType) qb.andWhere('e.event_type = :eventType', { eventType: params.eventType });
    if (params.severity) qb.andWhere('e.severity = :severity', { severity: params.severity });
    if (params.platform) qb.andWhere('e.platform = :platform', { platform: params.platform });
    if (params.accountName) qb.andWhere('e.account_name = :accountName', { accountName: params.accountName });
    if (params.taskId) qb.andWhere('e.task_id = :taskId', { taskId: params.taskId });
    if (params.startTime) qb.andWhere('e.occurred_at >= :startTime', { startTime: params.startTime });
    if (params.endTime) qb.andWhere('e.occurred_at <= :endTime', { endTime: params.endTime });

    qb.orderBy('e.occurred_at', 'DESC');
    qb.skip((page - 1) * pageSize).take(pageSize);

    const [items, total] = await qb.getManyAndCount();
    return { items, total, page, pageSize };
  }

  // -------------------- 校准记录查询 --------------------

  /**
   * 分页查询校准记录。
   */
  async listCalibrations(params: {
    page?: number;
    pageSize?: number;
    status?: CalibrationStatus;
    platform?: 'douyin' | 'xiaohongshu' | 'wechat_channel';
    accountName?: string;
    publishRecordId?: string;
    startTime?: Date;
    endTime?: Date;
  }): Promise<{ items: CalibrationRecordEntity[]; total: number; page: number; pageSize: number }> {
    const page = Math.max(1, params.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 20));

    const qb = this.calibrationRepo.createQueryBuilder('c');

    if (params.status) qb.andWhere('c.status = :status', { status: params.status });
    if (params.platform) qb.andWhere('c.platform = :platform', { platform: params.platform });
    if (params.accountName) qb.andWhere('c.account_name = :accountName', { accountName: params.accountName });
    if (params.publishRecordId) qb.andWhere('c.publish_record_id = :publishRecordId', { publishRecordId: params.publishRecordId });
    if (params.startTime) qb.andWhere('c.calibrated_at >= :startTime', { startTime: params.startTime });
    if (params.endTime) qb.andWhere('c.calibrated_at <= :endTime', { endTime: params.endTime });

    qb.orderBy('c.calibrated_at', 'DESC');
    qb.skip((page - 1) * pageSize).take(pageSize);

    const [items, total] = await qb.getManyAndCount();
    return { items, total, page, pageSize };
  }

  /**
   * 获取校准记录详情。
   */
  async getCalibration(id: string): Promise<CalibrationRecordEntity> {
    const record = await this.calibrationRepo.findOne({ where: { id } });
    if (!record) {
      throw new NotFoundException(`校准记录 ${id} 不存在`);
    }
    return record;
  }

  // -------------------- 发布记录查询 --------------------

  /**
   * 分页查询 Cookie 桥接层的发布记录（用于追踪降级事件）。
   */
  async listPublishRecords(params: {
    page?: number;
    pageSize?: number;
    platform?: 'douyin' | 'xiaohongshu' | 'wechat_channel';
    accountName?: string;
    status?: 'pending' | 'running' | 'success' | 'failed' | 'timeout' | 'retrying';
    publishSource?: 'oauth' | 'cookie' | 'cookie_only';
    startTime?: Date;
    endTime?: Date;
  }): Promise<{ items: PublishRecordEntity[]; total: number; page: number; pageSize: number }> {
    const page = Math.max(1, params.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 20));

    const qb = this.publishRepo.createQueryBuilder('p');

    if (params.platform) qb.andWhere('p.platform = :platform', { platform: params.platform });
    if (params.accountName) qb.andWhere('p.account_name = :accountName', { accountName: params.accountName });
    if (params.status) qb.andWhere('p.status = :status', { status: params.status });
    if (params.publishSource) qb.andWhere('p.publish_source = :publishSource', { publishSource: params.publishSource });
    if (params.startTime) qb.andWhere('p.created_at >= :startTime', { startTime: params.startTime });
    if (params.endTime) qb.andWhere('p.created_at <= :endTime', { endTime: params.endTime });

    qb.orderBy('p.created_at', 'DESC');
    qb.skip((page - 1) * pageSize).take(pageSize);

    const [items, total] = await qb.getManyAndCount();
    return { items, total, page, pageSize };
  }

  // -------------------- 指标汇总 --------------------

  /**
   * 获取 Cookie 桥接层全局指标（用于仪表盘）。
   *
   * 指标维度：
   *   - Cookie 状态分布（valid/invalid/unknown/expired）
   *   - 平台分布
   *   - 近 24h 事件统计（按 severity 分组）
   *   - 近 24h 降级触发次数
   *   - 近 24h 校准差异告警次数
   *   - 桥接层健康（熔断器状态 + spawn 通道负载）
   */
  async getMetrics(): Promise<{
    cookies: {
      total: number;
      byStatus: Record<CookieStatus, number>;
      byPlatform: Record<string, number>;
    };
    events: {
      last24h: {
        total: number;
        bySeverity: Record<EventSeverity, number>;
        fallbackTriggered: number;
        calibrationDivergent: number;
      };
    };
    calibrations: {
      last24h: {
        total: number;
        divergent: number;
        bothFailed: number;
      };
    };
    publishRecords: {
      last24h: {
        total: number;
        success: number;
        failed: number;
        bySource: Record<'oauth' | 'cookie' | 'cookie_only', number>;
      };
    };
  }> {
    const now = Date.now();
    const last24hStart = new Date(now - 24 * 60 * 60 * 1000);

    // Cookie 状态分布
    const cookieStatusCounts = await this.cookieRepo
      .createQueryBuilder('c')
      .select('c.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .groupBy('c.status')
      .getRawMany<{ status: CookieStatus; count: string }>();

    const byStatus: Record<CookieStatus, number> = {
      valid: 0,
      invalid: 0,
      unknown: 0,
      expired: 0,
    };
    for (const row of cookieStatusCounts) {
      byStatus[row.status] = Number.parseInt(row.count, 10);
    }

    // Cookie 平台分布
    const cookiePlatformCounts = await this.cookieRepo
      .createQueryBuilder('c')
      .select('c.platform', 'platform')
      .addSelect('COUNT(*)', 'count')
      .groupBy('c.platform')
      .getRawMany<{ platform: string; count: string }>();

    const byPlatform: Record<string, number> = {};
    for (const row of cookiePlatformCounts) {
      byPlatform[row.platform] = Number.parseInt(row.count, 10);
    }

    const cookieTotal = Object.values(byStatus).reduce((sum, n) => sum + n, 0);

    // 近 24h 事件统计（按 severity 分组）
    const eventSeverityCounts = await this.eventRepo
      .createQueryBuilder('e')
      .select('e.severity', 'severity')
      .addSelect('COUNT(*)', 'count')
      .where('e.occurred_at >= :start', { start: last24hStart })
      .groupBy('e.severity')
      .getRawMany<{ severity: EventSeverity; count: string }>();

    const bySeverity: Record<EventSeverity, number> = {
      info: 0,
      warning: 0,
      error: 0,
      critical: 0,
    };
    for (const row of eventSeverityCounts) {
      bySeverity[row.severity] = Number.parseInt(row.count, 10);
    }

    const eventTotal = Object.values(bySeverity).reduce((sum, n) => sum + n, 0);

    // 近 24h 降级触发次数
    const fallbackTriggered = await this.eventRepo.count({
      where: {
        eventType: 'fallback_triggered' as CookieEventType,
        occurredAt: MoreThanOrEqual(last24hStart),
      },
    });

    // 近 24h 校准差异告警
    const calibrationDivergent = await this.eventRepo.count({
      where: {
        eventType: 'calibration_divergent' as CookieEventType,
        occurredAt: MoreThanOrEqual(last24hStart),
      },
    });

    // 近 24h 校准记录统计
    const calibrationCounts = await this.calibrationRepo
      .createQueryBuilder('c')
      .select('c.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .where('c.calibrated_at >= :start', { start: last24hStart })
      .groupBy('c.status')
      .getRawMany<{ status: CalibrationStatus; count: string }>();

    const calibrationByStatus: Record<string, number> = {};
    for (const row of calibrationCounts) {
      calibrationByStatus[row.status] = Number.parseInt(row.count, 10);
    }

    const calibrationTotal = Object.values(calibrationByStatus).reduce((sum, n) => sum + n, 0);

    // 近 24h 发布记录统计
    const publishSourceCounts = await this.publishRepo
      .createQueryBuilder('p')
      .select('p.publish_source', 'source')
      .addSelect('p.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .where('p.created_at >= :start', { start: last24hStart })
      .groupBy('p.publish_source, p.status')
      .getRawMany<{ source: 'oauth' | 'cookie' | 'cookie_only'; status: string; count: string }>();

    const bySource: Record<'oauth' | 'cookie' | 'cookie_only', number> = {
      oauth: 0,
      cookie: 0,
      cookie_only: 0,
    };
    let publishSuccess = 0;
    let publishFailed = 0;
    let publishTotal = 0;

    for (const row of publishSourceCounts) {
      const count = Number.parseInt(row.count, 10);
      bySource[row.source] += count;
      publishTotal += count;
      if (row.status === 'success') publishSuccess += count;
      if (row.status === 'failed' || row.status === 'timeout') publishFailed += count;
    }

    return {
      cookies: {
        total: cookieTotal,
        byStatus,
        byPlatform,
      },
      events: {
        last24h: {
          total: eventTotal,
          bySeverity,
          fallbackTriggered,
          calibrationDivergent,
        },
      },
      calibrations: {
        last24h: {
          total: calibrationTotal,
          divergent: calibrationByStatus.divergent ?? 0,
          bothFailed: calibrationByStatus.both_failed ?? 0,
        },
      },
      publishRecords: {
        last24h: {
          total: publishTotal,
          success: publishSuccess,
          failed: publishFailed,
          bySource,
        },
      },
    };
  }

  // -------------------- 时间范围辅助 --------------------

  /**
   * 查询指定时间范围内的 Cookie 状态快照（用于趋势图）。
   */
  async getCookiesStatusTimeline(
    startTime: Date,
    endTime: Date,
    granularity: 'hour' | 'day' = 'hour',
  ): Promise<Array<{ timestamp: string; valid: number; invalid: number; expired: number; unknown: number }>> {
    // 简化实现：按 granularity 分组统计 last_check_at 落在该时段的 Cookie 状态
    // 生产环境建议使用 TimescaleDB 或预聚合表
    const format = granularity === 'hour' ? 'YYYY-MM-DD HH:00' : 'YYYY-MM-DD';
    const rows = await this.cookieRepo
      .createQueryBuilder('c')
      .select(`TO_CHAR(c.last_check_at, :format)`, 'timestamp')
      .addSelect('c.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .where('c.last_check_at BETWEEN :start AND :end', { start: startTime, end: endTime })
      .groupBy(`TO_CHAR(c.last_check_at, :format)`)
      .addGroupBy('c.status')
      .orderBy('timestamp', 'ASC')
      .setParameters({ format })
      .getRawMany<{ timestamp: string; status: CookieStatus; count: string }>();

    // 转换为时间序列
    const grouped = new Map<string, { valid: number; invalid: number; expired: number; unknown: number }>();
    for (const row of rows) {
      if (!grouped.has(row.timestamp)) {
        grouped.set(row.timestamp, { valid: 0, invalid: 0, expired: 0, unknown: 0 });
      }
      const entry = grouped.get(row.timestamp)!;
      entry[row.status] = Number.parseInt(row.count, 10);
    }

    return Array.from(grouped.entries()).map(([timestamp, counts]) => ({ timestamp, ...counts }));
  }
}
