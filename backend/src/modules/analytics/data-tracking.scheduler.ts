import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { AnalyticsService } from './analytics.service';
import { PublishRecordEntity } from '../publish/entities/publish-record.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PlatformAdapterFactory } from '../platform-adapter/services/platform-adapter.factory';
import { PlatformAccountEntity } from '../matrix/entities/platform-account.entity';

/**
 * 数据追踪定时调度器
 *
 * 设计意图：
 *   实现 Task 7.2「定时拉取各平台数据指标」，
 *   每 30 分钟扫描所有已发布内容，调用对应平台 API 拉取最新指标，
 *   更新 data_tracking_records 表的 metrics 与 lastUpdated 字段。
 *
 * 失败策略（P0-09: 禁止 mock 数据）：
 *   - 平台 API 不可用或未实现适配器时，跳过该记录并在日志中标注 unavailable
 *   - 绝不生成伪造数据，绝不写入 source='mock' 的虚假指标
 *   - 单条记录拉取失败不影响其他记录，错误记录在日志中
 *
 * 平台 API 接入说明：
 *   通过 PlatformAdapterFactory 抽象各平台 API 调用，
 *   若具体平台的 getAccountData / getContentData 方法未实现，
 *   或适配器不存在、或 token 失效，均视为拉取失败并跳过。
 */
@Injectable()
export class DataTrackingScheduler {
  private readonly logger = new Logger(DataTrackingScheduler.name);

  constructor(
    private readonly analyticsService: AnalyticsService,
    @InjectRepository(PlatformAccountEntity)
    private readonly accountRepo: Repository<PlatformAccountEntity>,
    private readonly adapterFactory: PlatformAdapterFactory,
  ) { }

  /**
   * 每 30 分钟拉取一次各平台已发布内容的数据指标
   *
   * Cron 表达式：每 30 分钟执行一次（ minute 0 和 30 触发）
   * 设计依据：与 AnalyticsSyncService 的 EVERY_2_HOURS 错开，
   *   追踪调度器专注于按"发布事件"粒度更新数据，频率更高以保证数据新鲜度
   */
  @Cron('0,30 * * * *')
  async runScheduledTrackingSync(): Promise<void> {
    this.logger.log('启动数据追踪定时同步任务');
    try {
      const records = await this.analyticsService.findPublishedRecordsForSync(30);
      if (records.length === 0) {
        this.logger.debug('无待同步的已发布记录');
        return;
      }
      this.logger.log(`发现 ${records.length} 条已发布记录待同步`);

      let success = 0;
      let failed = 0;
      let unavailable = 0;

      for (const record of records) {
        try {
          const result = await this.pullMetricsForRecord(record);
          if (result.source === 'unavailable') {
            unavailable++;
          } else {
            success++;
          }
        } catch (err) {
          failed++;
          this.logger.warn(
            `拉取记录 ${record.id} 数据失败: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }

      this.logger.log(
        `数据追踪同步完成: 总计=${records.length}, 成功=${success}, 失败=${failed}, 不可用=${unavailable}`,
      );
    } catch (error) {
      this.logger.error(
        `数据追踪定时任务执行失败: ${(error as Error).message}`,
        (error as Error).stack,
      );
    }
  }

  /**
   * 拉取单条发布记录的数据指标
   *
   * 策略（P0-09: 禁止 mock 数据）：
   *   1. 若 PlatformAdapterFactory 中存在该平台适配器且 token 有效，调用真实 API
   *   2. 否则跳过该记录，返回 source='unavailable'，绝不生成伪造数据
   */
  private async pullMetricsForRecord(
    record: PublishRecordEntity,
  ): Promise<{ source: 'platform' | 'unavailable' }> {
    const realMetrics = await this.tryPullFromPlatformAdapter(record);
    if (realMetrics) {
      await this.analyticsService.updateTrackingMetrics(
        record.id,
        realMetrics,
        'platform',
      );
      return { source: 'platform' };
    }

    this.logger.warn(
      `记录 ${record.id} 平台=${record.platform} 无可用适配器或 token，跳过数据拉取（不生成 mock）`,
    );
    return { source: 'unavailable' };
  }

  /**
   * 尝试通过 PlatformAdapterFactory 拉取真实数据
   *
   * @returns 规范化指标；若适配器不存在或拉取失败返回 null
   */
  private async tryPullFromPlatformAdapter(
    record: PublishRecordEntity,
  ): Promise<{
    plays: number;
    likes: number;
    comments: number;
    shares: number;
    saves: number;
    followers: number;
  } | null> {
    try {
      if (!record.platform || !this.adapterFactory.has(record.platform)) {
        return null;
      }
      const adapter = this.adapterFactory.get(record.platform);
      if (!adapter.getAccountData) {
        return null;
      }

      // 获取账号信息以解析 token
      if (!record.accountId) return null;
      const account = await this.accountRepo.findOne({
        where: { id: record.accountId },
      });
      if (!account) return null;

      const token = this.resolveToken(account);
      if (!token) return null;

      const raw = await adapter.getAccountData(
        account.platformUserId || account.id,
        token,
      );

      // 复用 AnalyticsSyncService 的规范化逻辑
      return {
        plays: this.toNumber(raw.views ?? raw.play_count ?? raw.impressions),
        likes: this.toNumber(raw.likes ?? raw.digg_count),
        comments: this.toNumber(raw.comments ?? raw.comment_count),
        shares: this.toNumber(raw.shares ?? raw.share_count),
        saves: this.toNumber(raw.saves ?? raw.collect_count),
        followers: this.toNumber(raw.followers ?? raw.follower_count),
      };
    } catch (err) {
      this.logger.debug(
        `平台适配器拉取失败 platform=${record.platform}: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }

  /**
   * 模拟数据生成器 — 已删除（P0-09: 禁止 mock 数据）
   *
   * 历史说明：此前此方法基于发布时间生成随机播放/互动/粉丝数据，
   * 用于平台 API 未接入时的降级展示。该行为违反"真实数据优先"原则，
   * 已于 P0-09 中删除。平台 API 不可用时由 pullMetricsForRecord 跳过并告警。
   */

  private resolveToken(account: PlatformAccountEntity): string | null {
    if (account.accessToken && this.isTokenValid(account.tokenExpiresAt)) {
      return account.accessToken;
    }
    if (account.cookieData) {
      return account.cookieData;
    }
    return null;
  }

  private isTokenValid(expiresAt: Date | null): boolean {
    if (!expiresAt) return true;
    return expiresAt.getTime() > Date.now();
  }

  private toNumber(value: unknown): number {
    const num = Number(value);
    return isNaN(num) ? 0 : num;
  }
}
