import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NotificationService } from '../notification/notification.service';
import { ContentStatEntity } from '../content/entities/content-stat.entity';
import { PlatformAccountEntity } from '../matrix/entities/platform-account.entity';
import {
  AnalyticsAlertRuleEntity,
  AlertMetric,
  AlertOperator,
} from './analytics-alert-rule.entity';
import { AnalyticsAlertEventEntity } from './analytics-alert-event.entity';

/**
 * 效果预警服务
 * 职责：
 * 1. 定时评估所有启用的预警规则（每 5 分钟）
 * 2. 支持绝对阈值（gt/lt/gte/lte）与变化率（drop/spike）两类检测
 * 3. 触发预警时创建事件记录并通过 NotificationService 推送通知
 * 4. 冷却期防抖：同一规则在冷却期内不重复触发
 * 支撑 12 步闭环中「效果追踪」环节的异常预警
 */
@Injectable()
export class AlertService {
  private readonly logger = new Logger(AlertService.name);
  /** drop/spike 基线窗口：取最近 N 个数据点的均值作为历史基线（2026-08-23 P2 修复） */
  private static readonly BASELINE_WINDOW_POINTS = 10;

  constructor(
    @InjectRepository(AnalyticsAlertRuleEntity)
    private readonly ruleRepo: Repository<AnalyticsAlertRuleEntity>,
    @InjectRepository(AnalyticsAlertEventEntity)
    private readonly eventRepo: Repository<AnalyticsAlertEventEntity>,
    @InjectRepository(ContentStatEntity)
    private readonly statRepo: Repository<ContentStatEntity>,
    @InjectRepository(PlatformAccountEntity)
    private readonly accountRepo: Repository<PlatformAccountEntity>,
    private readonly notificationService: NotificationService,
  ) {}

  /**
   * 定时评估预警规则：每 5 分钟
   */
  @Cron(CronExpression.EVERY_5_MINUTES)
  async runAlertCheck(): Promise<void> {
    this.logger.log('执行预警规则评估');
    try {
      const rules = await this.ruleRepo.find({ where: { isEnabled: true } });
      for (const rule of rules) {
        await this.evaluateRule(rule).catch((err) => {
          this.logger.error(`规则 ${rule.name} 评估失败: ${(err as Error).message}`);
        });
      }
    } catch (err) {
      this.logger.error(`预警评估异常: ${(err as Error).message}`, (err as Error).stack);
    }
  }

  /**
   * 评估单条预警规则
   *
   * 2026-08-23 P2 语义修复：drop/spike 的 threshold 现在表示"百分比阈值"，
   * 基线取最近 N 个数据点的历史均值（此前误把 threshold 当基线传入
   * 百分比计算，导致 drop/spike 规则几乎永远无法触发/误触发）。
   */
  async evaluateRule(rule: AnalyticsAlertRuleEntity): Promise<AnalyticsAlertEventEntity | null> {
    if (this.isInCooldown(rule)) return null;

    const metricValue = await this.getMetricValue(rule.metric, rule.platform);
    if (metricValue === null) return null;

    let triggered = false;
    let baseline: number | null = null;
    if (rule.operator === 'drop' || rule.operator === 'spike') {
      baseline = await this.getBaselineMetric(rule.metric, rule.platform);
      triggered = this.checkRateThreshold(rule.operator, metricValue, baseline, rule.threshold);
    } else {
      triggered = this.checkThreshold(metricValue, rule.operator, rule.threshold);
    }
    if (!triggered) return null;

    return this.triggerAlert(rule, metricValue, baseline);
  }

  /**
   * 创建预警规则
   */
  async createRule(
    data: Omit<AnalyticsAlertRuleEntity, 'id' | 'createdAt' | 'updatedAt' | 'lastTriggeredAt'>,
  ): Promise<AnalyticsAlertRuleEntity> {
    const rule = this.ruleRepo.create(data);
    const saved = await this.ruleRepo.save(rule);
    this.logger.log(`预警规则已创建: ${saved.name}`);
    return saved;
  }

  /**
   * 查询预警规则列表
   */
  async listRules(isEnabled?: boolean): Promise<AnalyticsAlertRuleEntity[]> {
    const where: Record<string, unknown> = {};
    if (isEnabled !== undefined) where.isEnabled = isEnabled;
    return this.ruleRepo.find({ where, order: { createdAt: 'DESC' } });
  }

  /**
   * 更新预警规则
   */
  async updateRule(
    id: string,
    patch: Partial<Pick<AnalyticsAlertRuleEntity, 'name' | 'threshold' | 'isEnabled' | 'severity' | 'cooldownMinutes'>>,
  ): Promise<AnalyticsAlertRuleEntity> {
    const rule = await this.ruleRepo.findOne({ where: { id } });
    if (!rule) throw new NotFoundException(`预警规则不存在: ${id}`);
    Object.assign(rule, patch);
    return this.ruleRepo.save(rule);
  }

  /**
   * 查询预警事件列表
   */
  async listEvents(
    page = 1,
    pageSize = 20,
  ): Promise<{ items: AnalyticsAlertEventEntity[]; total: number }> {
    const size = Math.min(pageSize, 100);
    const [items, total] = await this.eventRepo.findAndCount({
      order: { createdAt: 'DESC' },
      skip: (page - 1) * size,
      take: size,
    });
    return { items, total };
  }

  /**
   * 标记预警事件已处理
   */
  async resolveEvent(eventId: string): Promise<AnalyticsAlertEventEntity> {
    const event = await this.eventRepo.findOne({ where: { id: eventId } });
    if (!event) throw new NotFoundException(`预警事件不存在: ${eventId}`);
    event.isResolved = true;
    return this.eventRepo.save(event);
  }

  /**
   * 触发预警：创建事件、推送通知、更新规则冷却时间
   * @param baseline drop/spike 规则的历史均值基线（绝对阈值规则为 null）
   */
  private async triggerAlert(
    rule: AnalyticsAlertRuleEntity,
    actualValue: number,
    baseline: number | null = null,
  ): Promise<AnalyticsAlertEventEntity> {
    const message = this.buildAlertMessage(rule, actualValue, baseline);
    const event = this.eventRepo.create({
      ruleId: rule.id,
      ruleName: rule.name,
      metric: rule.metric,
      actualValue,
      threshold: rule.threshold,
      severity: rule.severity,
      platform: rule.platform,
      message,
    });
    const saved = await this.eventRepo.save(event);

    await this.notifyAlert(rule, message);
    rule.lastTriggeredAt = new Date();
    await this.ruleRepo.save(rule);
    this.logger.warn(`预警触发: ${rule.name}, 实际值=${actualValue}, 阈值=${rule.threshold}`);
    return saved;
  }

  /**
   * 推送预警通知（广播 + 系统告警）
   */
  private async notifyAlert(rule: AnalyticsAlertRuleEntity, message: string): Promise<void> {
    try {
      await this.notificationService.sendSystemAlert(rule.name, message);
    } catch (err) {
      this.logger.error(`预警通知发送失败: ${(err as Error).message}`);
    }
  }

  /**
   * 检查绝对阈值是否触发（gt/lt/gte/lte）
   * drop/spike 已改为百分比语义（checkRateThreshold），不再走此路径
   */
  private checkThreshold(value: number, operator: AlertOperator, threshold: number): boolean {
    switch (operator) {
      case 'gt': return value > threshold;
      case 'lt': return value < threshold;
      case 'gte': return value >= threshold;
      case 'lte': return value <= threshold;
      default: return false;
    }
  }

  /**
   * 检查变化率阈值（drop/spike，threshold 为百分比）
   *
   * 2026-08-23 P2 修复：基线为窗口历史均值；此前误将 threshold 当作基线，
   * 导致 `calcDropPercent(value, threshold) > threshold` 的荒谬比较，
   * drop 规则永远无法触发、spike 语义错误。
   */
  private checkRateThreshold(
    operator: 'drop' | 'spike',
    current: number,
    baseline: number | null,
    thresholdPercent: number,
  ): boolean {
    if (operator === 'drop') {
      if (baseline === null || baseline <= 0) return false;
      return this.calcDropPercent(current, baseline) > thresholdPercent;
    }
    // spike：基线缺失/为零时，只要当前值 >0 即视为从零暴涨
    if (baseline === null || baseline <= 0) return current > 0;
    return this.calcSpikePercent(current, baseline) > thresholdPercent;
  }

  private calcDropPercent(current: number, baseline: number): number {
    if (baseline <= 0) return 0;
    return ((baseline - current) / baseline) * 100;
  }

  private calcSpikePercent(current: number, baseline: number): number {
    if (baseline <= 0) return current > 0 ? 100 : 0;
    return ((current - baseline) / baseline) * 100;
  }

  /**
   * 判断规则是否在冷却期内
   */
  private isInCooldown(rule: AnalyticsAlertRuleEntity): boolean {
    if (!rule.lastTriggeredAt) return false;
    const cooldownMs = rule.cooldownMinutes * 60 * 1000;
    return Date.now() - rule.lastTriggeredAt.getTime() < cooldownMs;
  }

  /**
   * 构建预警描述
   */
  private buildAlertMessage(
    rule: AnalyticsAlertRuleEntity,
    actualValue: number,
    baseline: number | null = null,
  ): string {
    const opDesc: Record<string, string> = {
      gt: '超过', lt: '低于', gte: '不低于', lte: '不高于',
      drop: '较基线均值下降幅度超过', spike: '较基线均值上涨幅度超过',
    };
    const baselineSuffix =
      (rule.operator === 'drop' || rule.operator === 'spike') && baseline !== null
        ? `，基线均值 ${baseline.toFixed(2)}`
        : '';
    return `指标 ${rule.metric} ${opDesc[rule.operator] || '触发'} 阈值 ${rule.threshold}%，` +
      `当前值 ${actualValue.toFixed(2)}${baselineSuffix}，平台: ${rule.platform || '全部'}`;
  }

  /**
   * 获取指标当前值
   */
  private async getMetricValue(metric: AlertMetric, platform: string): Promise<number | null> {
    if (metric === 'follower_count') {
      return this.getAccountMetric(platform, 'follower');
    }
    return this.getStatMetric(metric, platform);
  }

  /**
   * 获取 drop/spike 基线：最近 N 个数据点的历史均值（2026-08-23 P2 新增）
   *
   * 窗口口径：
   *   - 内容统计类指标：最近更新的 N 条 content_stats 行的指标均值
   *   - follower_count：最近同步的 N 个平台账号的粉丝数均值
   * 无数据时返回 null（规则跳过，不误报）
   */
  private async getBaselineMetric(metric: AlertMetric, platform: string): Promise<number | null> {
    if (metric === 'follower_count') {
      return this.getAccountWindowMean(platform);
    }
    return this.getStatWindowMean(metric, platform);
  }

  /** 最近 N 条内容统计行的指标均值（drop/spike 基线） */
  private async getStatWindowMean(metric: AlertMetric, platform: string): Promise<number | null> {
    const columnMap: Partial<Record<AlertMetric, string>> = {
      engagement_rate: 's.engagementRate',
      views: 's.views',
      likes: 's.likes',
      comments: 's.comments',
      shares: 's.shares',
    };
    const column = columnMap[metric];
    if (!column) return null;

    try {
      const qb = this.statRepo.createQueryBuilder('s').select(column, 'value');
      if (platform) {
        qb.leftJoin('contents', 'c', 'c."id"::text = s.content_id')
          .andWhere('c.platform = :platform', { platform });
      }
      const rows = await qb
        .orderBy('s.updated_at', 'DESC')
        .take(AlertService.BASELINE_WINDOW_POINTS)
        .getRawMany<{ value: string | number | null }>();
      const values = rows
        .map((r) => Number(r?.value))
        .filter((v) => Number.isFinite(v));
      if (values.length === 0) return null;
      return values.reduce((sum, v) => sum + v, 0) / values.length;
    } catch (err) {
      this.logger.error(`基线窗口查询失败(${metric}): ${(err as Error).message}`);
      return null;
    }
  }

  /** 最近同步的 N 个账号的粉丝数均值（follower_count 的 drop/spike 基线） */
  private async getAccountWindowMean(platform: string): Promise<number | null> {
    try {
      const qb = this.accountRepo
        .createQueryBuilder('a')
        .select('a.followerCount', 'value');
      if (platform) qb.andWhere('a.platform = :platform', { platform });
      const rows = await qb
        .orderBy('a.last_sync_at', 'DESC')
        .take(AlertService.BASELINE_WINDOW_POINTS)
        .getRawMany<{ value: string | number | null }>();
      const values = rows
        .map((r) => Number(r?.value))
        .filter((v) => Number.isFinite(v));
      if (values.length === 0) return null;
      return values.reduce((sum, v) => sum + v, 0) / values.length;
    } catch (err) {
      this.logger.error(`基线窗口查询失败(follower_count): ${(err as Error).message}`);
      return null;
    }
  }

  /**
   * 从内容统计表获取聚合指标
   */
  private async getStatMetric(metric: AlertMetric, platform: string): Promise<number | null> {
    const qb = this.statRepo.createQueryBuilder('s');
    const columnMap: Record<string, string> = {
      engagement_rate: 'AVG(s.engagementRate)',
      views: 'SUM(s.views)',
      likes: 'SUM(s.likes)',
      comments: 'SUM(s.comments)',
      shares: 'SUM(s.shares)',
    };
    const expr = columnMap[metric];
    if (!expr) return null;

    qb.select(expr, 'value');
    if (platform) {
      // 2026-08-22：显式物理列 join + ::text 对齐（同 analytics.getRanking 修复）
      qb.leftJoin('contents', 'c', 'c."id"::text = s.content_id')
        .andWhere('c.platform = :platform', { platform });
    }
    const row = await qb.getRawOne();
    return row ? Number(row.value) || 0 : null;
  }

  /**
   * 从账号表获取指标
   */
  private async getAccountMetric(platform: string, type: string): Promise<number | null> {
    const qb = this.accountRepo.createQueryBuilder('a').select('AVG(a.healthScore)', 'value');
    if (type === 'follower') {
      qb.select('SUM(a.followerCount)', 'value');
    }
    if (platform) qb.andWhere('a.platform = :platform', { platform });
    const row = await qb.getRawOne();
    return row ? Number(row.value) || 0 : null;
  }
}
