import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Observable, Subscriber } from 'rxjs';
import { NotificationGateway } from '../notification/notification.gateway';
import { ContentStatEntity } from '../content/entities/content-stat.entity';
import { PublishRecordEntity } from '../publish/entities/publish-record.entity';
import { PlatformAccountEntity } from '../matrix/entities/platform-account.entity';

/**
 * 实时监控服务
 * 职责：
 * 1. 每 30 秒采集一次核心指标快照
 * 2. 通过 WebSocket（NotificationGateway）实时推送指标更新
 * 3. 提供 SSE（Server-Sent Events）数据流供 HTTP 客户端订阅
 * 4. 维护最近 N 条指标快照供新订阅者快速追上
 * 支撑 12 步闭环中「效果追踪」环节的实时监控能力
 */
@Injectable()
export class RealtimeMonitorService {
  private readonly logger = new Logger(RealtimeMonitorService.name);
  private readonly snapshotBuffer: MetricSnapshot[] = [];
  private static readonly MAX_BUFFER = 60;

  /**
   * SSE 共享定时器（2026-08-23 P2 修复）：
   * 此前每个订阅者各自 setInterval 采集，N 个订阅 = N 倍 DB 聚合查询 + N 次
   * WebSocket 广播。现改为引用计数的单一 30s 定时器：首个订阅启动，
   * 订阅归零停止；快照统一分发给全部 subscriber。
   */
  private readonly sseSubscribers = new Set<Subscriber<MessageEvent>>();
  private sseTimer: ReturnType<typeof setInterval> | null = null;
  private static readonly SSE_INTERVAL_MS = 30_000;

  constructor(
    @InjectRepository(ContentStatEntity)
    private readonly statRepo: Repository<ContentStatEntity>,
    @InjectRepository(PublishRecordEntity)
    private readonly recordRepo: Repository<PublishRecordEntity>,
    @InjectRepository(PlatformAccountEntity)
    private readonly accountRepo: Repository<PlatformAccountEntity>,
    private readonly notificationGateway: NotificationGateway,
  ) {}

  /**
   * 定时采集并推送：每 30 秒执行一次
   */
  @Cron('*/30 * * * * *')
  async collectAndPush(): Promise<void> {
    try {
      const snapshot = await this.collectSnapshot();
      this.bufferSnapshot(snapshot);
      this.pushViaWebSocket(snapshot);
    } catch (err) {
      this.logger.error(`实时监控采集失败: ${(err as Error).message}`);
    }
  }

  /**
   * 采集当前指标快照
   */
  async collectSnapshot(): Promise<MetricSnapshot> {
    const statAgg = await this.statRepo
      .createQueryBuilder('s')
      .select('SUM(s.views)', 'totalViews')
      .addSelect('SUM(s.likes)', 'totalLikes')
      .addSelect('SUM(s.comments)', 'totalComments')
      .addSelect('SUM(s.shares)', 'totalShares')
      .addSelect('AVG(s.engagementRate)', 'avgEngagement')
      .getRawOne();

    const accountAgg = await this.accountRepo
      .createQueryBuilder('a')
      .select('COUNT(a.id)', 'total')
      .addSelect("SUM(CASE WHEN a.accountStatus = 'active' THEN 1 ELSE 0 END)", 'active')
      .getRawOne();

    const todayRecords = await this.countTodayPublishes();

    return {
      timestamp: new Date().toISOString(),
      totalViews: Number(statAgg?.totalViews) || 0,
      totalLikes: Number(statAgg?.totalLikes) || 0,
      totalComments: Number(statAgg?.totalComments) || 0,
      totalShares: Number(statAgg?.totalShares) || 0,
      avgEngagementRate: Number(statAgg?.avgEngagement) || 0,
      totalAccounts: Number(accountAgg?.total) || 0,
      activeAccounts: Number(accountAgg?.active) || 0,
      todayPublishes: todayRecords,
    };
  }

  /**
   * 通过 WebSocket 广播指标快照
   */
  pushViaWebSocket(snapshot: MetricSnapshot): void {
    this.notificationGateway.broadcast('analytics_realtime', snapshot);
    this.logger.debug('已推送实时指标快照');
  }

  /**
   * 获取 SSE 数据流（共享定时器，每 30 秒推送一次快照）
   * 新订阅者会立即收到最近一条缓冲快照；订阅归零时定时器自动停止
   */
  getRealtimeStream(): Observable<MessageEvent> {
    return new Observable<MessageEvent>((subscriber) => {
      // 立即推送最近一条快照
      const latest = this.getLatestSnapshot();
      if (latest) {
        subscriber.next(this.toMessageEvent(latest));
      }

      this.sseSubscribers.add(subscriber);
      this.ensureSseTimerStarted();

      return () => {
        this.sseSubscribers.delete(subscriber);
        this.stopSseTimerIfIdle();
      };
    });
  }

  /** 首个订阅者到来时启动共享采集定时器（引用计数 >0） */
  private ensureSseTimerStarted(): void {
    if (this.sseTimer) return;
    this.sseTimer = setInterval(() => {
      void this.tickAndBroadcast();
    }, RealtimeMonitorService.SSE_INTERVAL_MS);
    this.logger.log(`SSE 共享定时器已启动（订阅数=${this.sseSubscribers.size}）`);
  }

  /** 订阅归零时停止定时器，避免空转查询 */
  private stopSseTimerIfIdle(): void {
    if (this.sseTimer && this.sseSubscribers.size === 0) {
      clearInterval(this.sseTimer);
      this.sseTimer = null;
      this.logger.log('SSE 订阅归零，共享定时器已停止');
    }
  }

  /** 单次采集：缓冲 + WebSocket 广播 + 分发给全部 SSE 订阅者 */
  private async tickAndBroadcast(): Promise<void> {
    try {
      const snapshot = await this.collectSnapshot();
      this.bufferSnapshot(snapshot);
      this.pushViaWebSocket(snapshot);
      for (const subscriber of [...this.sseSubscribers]) {
        try {
          subscriber.next(this.toMessageEvent(snapshot));
        } catch (err) {
          this.logger.warn(`SSE 分发失败，移除订阅者: ${(err as Error).message}`);
          this.sseSubscribers.delete(subscriber);
          this.stopSseTimerIfIdle();
        }
      }
    } catch (err) {
      this.logger.error(`SSE 推送失败: ${(err as Error).message}`);
    }
  }

  /**
   * 获取最近一条快照
   */
  getLatestSnapshot(): MetricSnapshot | null {
    if (this.snapshotBuffer.length === 0) return null;
    return this.snapshotBuffer[this.snapshotBuffer.length - 1];
  }

  /**
   * 获取历史快照列表
   */
  getSnapshotHistory(): MetricSnapshot[] {
    return [...this.snapshotBuffer];
  }

  /**
   * 统计今日发布数
   */
  private async countTodayPublishes(): Promise<number> {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return this.recordRepo
      .createQueryBuilder('r')
      .where('r.createdAt >= :today', { today })
      .getCount();
  }

  /**
   * 缓存快照（保留最近 MAX_BUFFER 条）
   */
  private bufferSnapshot(snapshot: MetricSnapshot): void {
    this.snapshotBuffer.push(snapshot);
    if (this.snapshotBuffer.length > RealtimeMonitorService.MAX_BUFFER) {
      this.snapshotBuffer.shift();
    }
  }

  private toMessageEvent(snapshot: MetricSnapshot): MessageEvent {
    return new MessageEvent('analytics', { data: JSON.stringify(snapshot) });
  }
}

/** 指标快照结构 */
export interface MetricSnapshot {
  timestamp: string;
  totalViews: number;
  totalLikes: number;
  totalComments: number;
  totalShares: number;
  avgEngagementRate: number;
  totalAccounts: number;
  activeAccounts: number;
  todayPublishes: number;
}
