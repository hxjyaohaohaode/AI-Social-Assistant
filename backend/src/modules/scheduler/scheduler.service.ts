import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CollectionTaskEntity } from '../collection/entities/collection-task.entity';
import { PlatformAccountEntity } from '../matrix/entities/platform-account.entity';
import { SecurityService } from '../matrix/services/security.service';
import { DouyinOAuthService } from '../matrix/services/douyin-oauth.service';
import { ReportGeneratorService } from '../analytics/report-generator.service';
import { CollectionService } from '../collection/services/collection.service';
import { NotificationService } from '../notification/notification.service';
// P1 令牌刷新收敛：委托给 TokenRefreshScheduler 的同一份私有逻辑，共享分布式锁键
import { TokenRefreshScheduler } from './tasks/token-refresh-scheduler';
import { DistributedLockService } from '../../common/lock/distributed-lock.service';

@Injectable()
export class SchedulerService {
  private readonly logger = new Logger(SchedulerService.name);
  /** 与 TokenRefreshScheduler 共享的锁键：保证两个入口互斥，防止并发重复刷新令牌 */
  private static readonly TOKEN_REFRESH_LOCK_KEY = 'cron:token-refresh';

  constructor(
    @InjectRepository(CollectionTaskEntity)
    private readonly collectionTaskRepo: Repository<CollectionTaskEntity>,
    @InjectRepository(PlatformAccountEntity)
    private readonly accountRepo: Repository<PlatformAccountEntity>,
    private readonly securityService: SecurityService,
    private readonly douyinOAuthService: DouyinOAuthService,
    private readonly reportGenerator: ReportGeneratorService,
    private readonly collectionService: CollectionService,
    private readonly notificationService: NotificationService,
    private readonly tokenRefreshScheduler: TokenRefreshScheduler,
    private readonly distributedLock: DistributedLockService,
  ) {}

  async handleCollectionTasks(): Promise<void> {
    this.logger.log('开始执行定时采集任务...');
    try {
      const tasks = await this.collectionTaskRepo.find({
        where: { isEnabled: true },
      });

      for (const task of tasks) {
        if (task.scheduleCron && this.shouldRunNow(task.scheduleCron)) {
          try {
            await this.collectionService.executeCollection(task.id);
            this.logger.log(`采集任务 ${task.id} 执行成功`);
          } catch (error) {
            this.logger.error(`采集任务 ${task.id} 执行失败: ${(error as Error).message}`);
          }
        }
      }
    } catch (error) {
      this.logger.error(`定时采集任务执行异常: ${(error as Error).message}`, (error as Error).stack);
    }
  }

  /**
   * 令牌刷新入口（P1 收敛）：
   * 原实现与 TokenRefreshScheduler 各自持有一份相同的刷新逻辑，多实例/双入口并发时
   * 会重复刷新同一账号（refresh token 单次使用语义被破坏）。
   * 现改为委托 TokenRefreshScheduler.runOnce()（唯一业务实现），并使用与其 @Cron 入口
   * 相同的分布式锁键 `cron:token-refresh` + withLockStrict 互斥：
   * - Redis 异常 → 抛错拒绝执行（fail-closed）
   * - 锁被占用   → 跳过本次
   */
  async handleTokenRefresh(): Promise<void> {
    try {
      const result = await this.distributedLock.withLockStrict(
        SchedulerService.TOKEN_REFRESH_LOCK_KEY,
        () => this.tokenRefreshScheduler.runOnce(),
      );
      if (result === null) {
        this.logger.debug('令牌刷新锁被占用 跳过本次执行');
      }
    } catch (err) {
      this.logger.error(`令牌刷新因 Redis 异常被拒绝(fail-closed): ${(err as Error).message}`);
    }
  }

  async handleWeeklyReport(): Promise<void> {
    this.logger.log('开始生成周报...');
    try {
      const report = await this.reportGenerator.generateWeeklyReport();
      this.logger.log('周报生成成功');
    } catch (error) {
      this.logger.error(`周报生成失败: ${(error as Error).message}`, (error as Error).stack);
    }
  }

  async handleMonthlyReport(): Promise<void> {
    this.logger.log('开始生成月报...');
    try {
      const report = await this.reportGenerator.generateMonthlyReport();
      this.logger.log('月报生成成功');
    } catch (error) {
      this.logger.error(`月报生成失败: ${(error as Error).message}`, (error as Error).stack);
    }
  }

  async handleHealthCheck(): Promise<void> {
    this.logger.log('开始健康检查...');
    try {
      const accounts = await this.accountRepo.find({
        where: { accountStatus: 'active' },
      });

      for (const account of accounts) {
        const isTokenExpired = account.tokenExpiresAt
          ? new Date() > account.tokenExpiresAt
          : false;

        if (isTokenExpired) {
          account.accountStatus = 'expired';
          account.healthScore = Math.max(0, account.healthScore - 10);
          await this.accountRepo.save(account);
          await this.notificationService.create(
            account.createdBy,
            'account_expired',
            '账号令牌过期',
            `账号 ${account.displayName || account.platformUsername} 的令牌已过期，请重新授权`,
          );
        }
      }
    } catch (error) {
      this.logger.error(`健康检查异常: ${(error as Error).message}`, (error as Error).stack);
    }
  }

  /**
   * 自研 5 段 cron 匹配器（分 时 日 月 周）。
   *
   * 支持语法（P1 修复）：
   *   - 星号        任意值
   *   - 星号加"/n"  步长（每 n 个单位）
   *   - "a-b"      闭区间
   *   - "a,b,c"    列表（元素可为单值或区间）
   *   - 单值       精确匹配；周字段支持 7 视为周日(0)
   *   - month 字段参与判断（旧实现完全忽略，导致 "0 0 1 1 *" 元旦任务全年每天执行）
   *
   * 不支持的语法（月份/星期英文名、问号、L、W、井号 等）：记录 WARN 并按"不匹配"处理
   * （fail-closed），防止静默按错误语义触发。
   *
   * DOM/DOW 组合规则遵循标准 cron：两者均为受限字段时取 OR，其一为星号时取 AND。
   */
  private shouldRunNow(cronExpression: string): boolean {
    const now = new Date();
    const parts = cronExpression.trim().split(/\s+/);
    if (parts.length !== 5) {
      this.warnBadCron(cronExpression, `字段数=${parts.length}（要求 5）`);
      return false;
    }

    const [minuteF, hourF, domF, monthF, dowF] = parts;
    const minute = now.getMinutes();
    const hour = now.getHours();
    const dayOfMonth = now.getDate();
    const month = now.getMonth() + 1; // cron 月份 1-12
    let dayOfWeek = now.getDay(); // cron 星期 0-6（0=周日）

    const minuteOk = this.matchCronField(minuteF, minute, 'minute', 0);
    const hourOk = this.matchCronField(hourF, hour, 'hour', 0);
    const monthOk = this.matchCronField(monthF, month, 'month', 1);
    if (!minuteOk || !hourOk || !monthOk) return false;

    const domRestricted = domF !== '*';
    const dowRestricted = dowF !== '*';
    if (!domRestricted && !dowRestricted) return true;

    // 标准cron：7 视为周日
    if (dayOfWeek === 7) dayOfWeek = 0;

    const domOk = this.matchCronField(domF, dayOfMonth, 'day-of-month', 1);
    const dowOk = this.matchCronField(dowF, dayOfWeek, 'day-of-week', 0);

    if (domRestricted && dowRestricted) {
      return domOk || dowOk; // 两者均受限时标准语义为 OR
    }
    return domRestricted ? domOk : dowOk;
  }

  /**
   * 匹配单个 cron 字段。返回 false 表示当前值不匹配或字段含不支持语法。
   * @param min 合法下界（用于步长对齐：星号加"/n" 从下界起算）
   */
  private matchCronField(field: string, value: number, name: string, min: number): boolean {
    let matched = false;
    for (const part of field.split(',')) {
      const step = this.parseStep(part, name);
      if (step === null) continue; // 解析失败已在 parseStep 内告警
      const range = part.split('/')[0];
      let lo: number;
      let hi: number;
      if (range === '*' || range === '') {
        lo = min;
        hi = Number.POSITIVE_INFINITY;
      } else if (range.includes('-')) {
        const [a, b] = range.split('-');
        lo = Number(a);
        hi = Number(b);
        if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo > hi) {
          this.warnBadCron(`${name} 字段`, `非法区间 "${part}"`);
          continue;
        }
      } else {
        lo = Number(range);
        if (!Number.isInteger(lo)) {
          this.warnBadCron(`${name} 字段`, `不支持的表达式 "${part}"（仅支持数字/*）`);
          continue;
        }
        hi = lo; // 单值
      }
      // 值域校验（month 1-12 / minute-hour 0-59|0-23 / dom 1-31 / dow 0-7）
      const bounds: Record<string, [number, number]> = {
        minute: [0, 59], hour: [0, 23], month: [1, 12],
        'day-of-month': [1, 31], 'day-of-week': [0, 7],
      };
      const [bLo, bHi] = bounds[name] ?? [0, 59];
      if (lo < bLo || (hi !== Number.POSITIVE_INFINITY && (hi < lo || hi > bHi))) {
        this.warnBadCron(`${name} 字段`, `"${part}" 超出合法范围 ${bLo}-${bHi}`);
        continue;
      }
      if (value >= lo && value <= hi && (value - lo) % step === 0) {
        matched = true;
      }
    }
    return matched;
  }

  /** 解析 "/n" 步长，缺省为 1；n 非法时告警并返回 null */
  private parseStep(part: string, name: string): number | null {
    const idx = part.indexOf('/');
    if (idx === -1) return 1;
    const n = Number(part.slice(idx + 1));
    if (!Number.isInteger(n) || n <= 0) {
      this.warnBadCron(`${name} 字段`, `非法步长 "${part}"`);
      return null;
    }
    return n;
  }

  /** 同一表达式只告警一次，避免每个 cron tick 刷屏 */
  private readonly badCronWarned = new Set<string>();
  private warnBadCron(expr: string, detail: string): void {
    if (this.badCronWarned.has(expr + detail)) return;
    this.badCronWarned.add(expr + detail);
    this.logger.warn(`无法解析的 cron 表达式 "${expr}"：${detail}，本次及后续均按不匹配处理`);
  }
}
