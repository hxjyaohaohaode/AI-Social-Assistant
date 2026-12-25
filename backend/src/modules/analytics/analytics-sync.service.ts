import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PlatformAdapterFactory } from '../platform-adapter/services/platform-adapter.factory';
import { PlatformAccountEntity } from '../matrix/entities/platform-account.entity';
import { ContentStatEntity } from '../content/entities/content-stat.entity';
import { ContentEntity } from '../content/entities/content.entity';
import { AnalyticsSyncLogEntity } from './analytics-sync-log.entity';

/**
 * 多平台数据拉取服务
 * 职责：
 * 1. 定时拉取：每 2 小时自动同步所有活跃平台账号的数据
 * 2. 触发式拉取：支持手动触发或事件驱动同步单个/全部平台
 * 3. 通过 PlatformAdapterFactory 调用各平台 API 获取最新指标
 * 4. 将拉取的数据写入 content_stats 表，并记录同步日志
 * 支撑 12 步闭环中「效果追踪」环节的数据采集
 */
@Injectable()
export class AnalyticsSyncService {
  private readonly logger = new Logger(AnalyticsSyncService.name);

  constructor(
    @InjectRepository(AnalyticsSyncLogEntity)
    private readonly syncLogRepo: Repository<AnalyticsSyncLogEntity>,
    @InjectRepository(PlatformAccountEntity)
    private readonly accountRepo: Repository<PlatformAccountEntity>,
    @InjectRepository(ContentStatEntity)
    private readonly statRepo: Repository<ContentStatEntity>,
    @InjectRepository(ContentEntity)
    private readonly contentRepo: Repository<ContentEntity>,
    private readonly adapterFactory: PlatformAdapterFactory,
  ) {}

  /**
   * 定时同步：每 2 小时执行一次全平台数据拉取
   */
  @Cron(CronExpression.EVERY_2_HOURS)
  async runScheduledSync(): Promise<void> {
    this.logger.log('启动定时数据同步任务');
    await this.syncAllPlatforms('scheduled');
  }

  /**
   * 同步所有平台数据
   */
  async syncAllPlatforms(
    triggerType: 'scheduled' | 'triggered' | 'event' = 'triggered',
  ): Promise<AnalyticsSyncLogEntity[]> {
    const platforms = this.getActivePlatforms();
    const logs: AnalyticsSyncLogEntity[] = [];
    for (const platform of platforms) {
      const log = await this.syncPlatform(platform, triggerType);
      logs.push(log);
    }
    this.logger.log(`全平台同步完成: ${logs.length} 个平台`);
    return logs;
  }

  /**
   * 同步单个平台数据
   */
  async syncPlatform(
    platform: string,
    triggerType: 'scheduled' | 'triggered' | 'event' = 'triggered',
  ): Promise<AnalyticsSyncLogEntity> {
    const log = this.syncLogRepo.create({
      triggerType,
      platform,
      status: 'running',
      startedAt: new Date(),
    });
    await this.syncLogRepo.save(log);

    const startTime = Date.now();
    let pulled = 0;
    let updated = 0;
    let failed = 0;
    let errorMsg: string | null = null;

    try {
      const accounts = await this.getActiveAccounts(platform);
      for (const account of accounts) {
        try {
          const result = await this.pullAccountData(account);
          pulled += result.pulled;
          updated += result.updated;
        } catch (err) {
          failed++;
          this.logger.warn(`账号 ${account.id} 数据拉取失败: ${(err as Error).message}`);
        }
      }
      log.status = failed > 0 && pulled === 0 ? 'failed' : failed > 0 ? 'partial' : 'success';
    } catch (err) {
      log.status = 'failed';
      errorMsg = (err as Error).message;
    }

    log.recordsPulled = pulled;
    log.recordsUpdated = updated;
    log.recordsFailed = failed;
    log.errorMessage = errorMsg;
    log.finishedAt = new Date();
    log.durationMs = Date.now() - startTime;
    return this.syncLogRepo.save(log);
  }

  /**
   * 拉取单个账号的数据并更新内容统计
   */
  private async pullAccountData(
    account: PlatformAccountEntity,
  ): Promise<{ pulled: number; updated: number }> {
    if (!this.adapterFactory.has(account.platform)) {
      this.logger.debug(`平台 ${account.platform} 无适配器，跳过`);
      return { pulled: 0, updated: 0 };
    }
    const adapter = this.adapterFactory.get(account.platform);
    if (!adapter.getAccountData) {
      return { pulled: 0, updated: 0 };
    }

    const token = this.resolveToken(account);
    if (!token) {
      this.logger.debug(`账号 ${account.id} 无有效 token，跳过`);
      return { pulled: 0, updated: 0 };
    }

    const raw = await adapter.getAccountData(account.platformUserId || account.id, token);
    const stats = this.normalizePlatformData(raw);
    const updated = await this.applyStatsToContents(account, stats);

    await this.accountRepo.update(account.id, { lastSyncAt: new Date() });
    return { pulled: 1, updated };
  }

  /**
   * 将拉取的数据应用到关联内容的统计记录
   */
  private async applyStatsToContents(
    account: PlatformAccountEntity,
    stats: NormalizedStats,
  ): Promise<number> {
    const contents = await this.contentRepo.find({
      where: { platform: account.platform },
      take: 100,
    });
    let updated = 0;
    for (const content of contents) {
      const existing = await this.statRepo.findOne({
        where: { contentId: content.id },
      });
      if (existing) {
        existing.views = stats.views || existing.views;
        existing.likes = stats.likes || existing.likes;
        existing.comments = stats.comments || existing.comments;
        existing.shares = stats.shares || existing.shares;
        existing.saves = stats.saves || existing.saves;
        existing.engagementRate = stats.engagementRate ?? existing.engagementRate;
        existing.lastCollectedAt = new Date();
        await this.statRepo.save(existing);
        updated++;
      }
    }
    return updated;
  }

  /**
   * 获取平台活跃账号列表
   */
  private async getActiveAccounts(platform: string): Promise<PlatformAccountEntity[]> {
    return this.accountRepo.find({
      where: { platform: platform as PlatformAccountEntity['platform'], accountStatus: 'active' },
      take: 50,
    });
  }

  /**
   * 获取所有需要同步的活跃平台列表
   */
  private getActivePlatforms(): string[] {
    const platforms: string[] = [];
    for (const adapter of this.adapterFactory.getAll()) {
      const caps = adapter.getCapabilities();
      if (caps.canCollectData) {
        platforms.push(adapter.platform);
      }
    }
    return platforms;
  }

  /**
   * 解析账号可用 token（优先 access_token，其次 cookie）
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

  /**
   * 将平台原始数据规范化为统一指标结构
   */
  private normalizePlatformData(raw: Record<string, unknown>): NormalizedStats {
    return {
      views: this.toNumber(raw.views ?? raw.play_count ?? raw.impressions),
      likes: this.toNumber(raw.likes ?? raw.digg_count),
      comments: this.toNumber(raw.comments ?? raw.comment_count),
      shares: this.toNumber(raw.shares ?? raw.share_count),
      saves: this.toNumber(raw.saves ?? raw.collect_count),
      engagementRate: this.toNumber(raw.engagement_rate),
    };
  }

  private toNumber(value: unknown): number {
    const num = Number(value);
    return isNaN(num) ? 0 : num;
  }

  /**
   * 查询同步日志
   */
  async listSyncLogs(
    page = 1,
    pageSize = 20,
  ): Promise<{ items: AnalyticsSyncLogEntity[]; total: number }> {
    const size = Math.min(pageSize, 100);
    const [items, total] = await this.syncLogRepo.findAndCount({
      order: { createdAt: 'DESC' },
      skip: (page - 1) * size,
      take: size,
    });
    return { items, total };
  }
}

/** 规范化后的统一指标结构 */
interface NormalizedStats {
  views: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  engagementRate: number | null;
}
