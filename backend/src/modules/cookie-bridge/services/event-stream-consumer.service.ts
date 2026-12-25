import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Inject,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { buildRedisOptions } from '../../../config/redis.config';
import { WebhookReceiverService } from './webhook-receiver.service';
import type { WebhookPayload } from '../interfaces/bridge-task.interface';

/**
 * EventStreamConsumerService — Redis Stream 消费者（Python cookie-auto → NestJS 异步事件通道）。
 *
 * 背景：
 *   Python 子系统通过 XADD 向 `cookie-auto:events:webhook` 写入事件（entry 结构
 *   { type, data(JSON 字符串), timestamp(Unix 秒字符串) }），此前 NestJS 侧零消费者，
 *   全部事件不可达。本服务补齐消费侧，复用 WebhookReceiverService 的处理与入库逻辑，
 *   与 HTTP Webhook 主链路共享幂等去重（task_id + event_type + occurred_at）。
 *
 * 可靠性设计（区别于 HTTP 主链路的进程级 fail-closed）：
 *   - OnModuleInit 同步返回、后台异步启动：Redis 不可用时仅 ERROR 日志 + 循环退避重试，
 *     不阻断应用进程启动
 *   - 独立 Redis 连接（不复用 REDIS_DEFAULT_CLIENT——其工厂在启动期 PING 失败会抛错阻断全局；
 *     也不复用 LockModule REDIS_CLIENT——其 retryStrategy 3 次后永久断开且语义为锁专用）
 *   - 消费者组 nest-consumer，首次创建从 '0' 起始（消费历史积压，避免部署窗口丢事件；
 *     重复消费由接收端幂等去重兜底）；已存在（BUSYGROUP）则忽略
 *   - 处理成功 XACK；失败不 ACK，留在 PEL 由 XAUTOCLAIM 重投；同一消息累计失败达
 *     MAX_ATTEMPTS(3) 次后放弃：XACK + ERROR 日志 + 计入 abandoned 计数
 *     （FallbackMatrixService 未接入：其公共 API 为 executeWithFallback 通道降级状态机，
 *     无"记录单条消息放弃"入口，语义不匹配，故仅日志 + 计数器）
 *   - 每 CLAIM_INTERVAL(60s) XAUTOCLAIM 空闲 > CLAIM_IDLE(5min) 的 pending 消息重投，
 *     防消费者崩溃导致事件滞留 PEL
 *   - OnModuleDestroy 平滑退出：stopping 标志 + await 在途批 + quit 连接
 *
 * 信息时效：截至 2026-08-23
 */

/** 注入 token：仅供测试替换底层 Redis 客户端（生产环境不注册该 provider，注入 undefined） */
export const COOKIE_STREAM_REDIS_OVERRIDE = 'COOKIE_STREAM_REDIS_OVERRIDE';

/** Stream 键名（单一事实源：python-services/cookie-auto/core/redis_client.py RedisKeys.WEBHOOK_EVENTS） */
export const COOKIE_EVENT_STREAM_KEY = 'cookie-auto:events:webhook';

/** 消费者组名 */
export const COOKIE_EVENT_STREAM_GROUP = 'nest-consumer';

/** 单次 XREADGROUP 最大条数 */
const READ_COUNT = 50;

/** XREADGROUP 阻塞时长（ms），同时决定平滑停机最大等待 */
const READ_BLOCK_MS = 5000;

/** 同一消息最大处理尝试次数，超过即放弃（XACK + 告警日志） */
const MAX_ATTEMPTS = 3;

/** XAUTOCLAIM 调度间隔（ms），环境变量 COOKIE_AUTO_STREAM_CLAIM_INTERVAL_MS 可覆盖 */
const CLAIM_INTERVAL_MS_DEFAULT = 60_000;

/** pending 消息最小空闲时长（ms），超过才重投，环境变量 COOKIE_AUTO_STREAM_CLAIM_IDLE_MS 可覆盖 */
const CLAIM_IDLE_MS_DEFAULT = 300_000;

/** 读循环异常后的退避上限（ms） */
const LOOP_BACKOFF_MAX_MS = 2000;

/**
 * 空读退避（ms）：XREADGROUP 返回 null 时短暂休眠再继续。
 * 生产环境 BLOCK 5000 本身会阻塞 5s，此值仅在"连接刚建立/唤醒竞态/mock 环境
 * 立即返回 null"等场景防止零开销忙旋（紧循环会以每秒百万次级分配 Promise
 * 导致 CPU/内存爆涨——2026-08-23 测试环境 OOM 实证）。
 */
const READ_IDLE_BACKOFF_MS = 200;

/** 合法平台枚举（与 cookie_events.platform 对齐）；缺失/非法时落 'unknown' 审计值 */
const VALID_PLATFORMS = ['douyin', 'xiaohongshu', 'wechat_channel'] as const;

/** detail 兜底序列化的最大长度（防止超长错误堆栈撑爆行存储） */
const DETAIL_MAX_LEN = 300;

/**
 * 底层 Redis 命令的最小结构面（生产传 ioredis 实例，测试传 mock 对象）。
 * 依赖 TS 方法参数双变使其与 ioredis 的强类型签名兼容。
 */
export interface StreamRedisLike {
  xgroup(...args: unknown[]): Promise<unknown>;
  xreadgroup(...args: unknown[]): Promise<unknown>;
  xautoclaim(...args: unknown[]): Promise<unknown>;
  xack(...args: unknown[]): Promise<unknown>;
  xlen(key: string): Promise<number>;
  quit(): Promise<unknown>;
  disconnect(): void;
  on(event: string, listener: (err: Error) => void): unknown;
}

/** Stream entry 解析结果 */
interface StreamEntry {
  id: string;
  type: string;
  data: Record<string, unknown>;
  timestamp: string;
}

/**
 * Python 事件 type → NestJS CookieEventType 映射表。
 *
 * Python 侧实际发射值为 kebab/snake 混合（实测样本见文件尾注释），
 * 归一化规则：trim + 小写 + kebab 转 snake 后查表；命中即映射，
 * 未命中但属于"已知扩展事件"则原样透传入库，完全未知则 WARN 后透传并计数。
 */
const PYTHON_TYPE_TO_NEST: Record<string, string> = {
  // 爬取类：Python 发射 kebab-case 'crawl-completed'，归一后映射到枚举 crawl_success
  crawl_completed: 'crawl_success',
  crawl_started: 'crawl_started',
  crawl_failed: 'crawl_failed',
  // 发布类（snake，identity）
  publish_started: 'publish_started',
  publish_success: 'publish_success',
  publish_failed: 'publish_failed',
  publish_timeout: 'publish_timeout',
  // Cookie 检测类（snake，identity）
  cookie_check_valid: 'cookie_check_valid',
  cookie_check_invalid: 'cookie_check_invalid',
  // 登录类（identity）
  login_qr_generated: 'login_qr_generated',
  login_success: 'login_success',
  login_failed: 'login_failed',
  login_expired: 'login_expired',
  // 校准类（snake，identity）
  calibration_divergent: 'calibration_divergent',
  calibration_both_failed: 'calibration_both_failed',
  // 其他（identity）
  account_rotated: 'account_rotated',
  fallback_triggered: 'fallback_triggered',
  fallback_recovered: 'fallback_recovered',
};

/** 已知扩展事件（不在 CookieEventType 枚举内，原样透传入库，不告警仅计数） */
const KNOWN_GENERIC_TYPES = new Set([
  'cookie_health_report', // Python 发射 'cookie-health-report'
  'alert_cookie_pool_low', // Python 发射 'alert-cookie-pool-low'
  'competitor_new_content', // Python 发射 'competitor-new-content'
  'cookie_refresh_needed', // Python 发射 'cookie-refresh-needed'
]);

/** 事件描述符：由归一化后的 Python type 决定 severity/title/detail 文案 */
interface EventDescriptor {
  severity: WebhookPayload['severity'];
  title: string;
  detail: (data: Record<string, unknown>) => string;
}

const str = (v: unknown): string => (v === undefined || v === null ? '' : String(v));

const EVENT_DESCRIPTORS: Record<string, EventDescriptor> = {
  crawl_completed: {
    severity: 'info',
    title: '爬取任务完成',
    detail: (d) => `平台 ${str(d.platform)} 采集完成，结果 ${str(d.results_count ?? 0)} 条`,
  },
  publish_started: {
    severity: 'info',
    title: '发布任务开始',
    detail: (d) => `任务 ${str(d.task_id)} 经 Cookie 通道开始发布`,
  },
  publish_success: {
    severity: 'info',
    title: '发布成功',
    detail: (d) =>
      `内容 ${str(d.platform_content_id ?? '-')} 发布成功${
        d.duration_ms !== undefined ? `，耗时 ${str(d.duration_ms)}ms` : ''
      }`,
  },
  publish_failed: {
    severity: 'error',
    title: '发布失败',
    detail: (d) => str(d.error_message) || '未知发布错误',
  },
  publish_timeout: {
    severity: 'error',
    title: '发布超时',
    detail: (d) => str(d.error_message) || '发布任务超时',
  },
  cookie_check_valid: {
    severity: 'info',
    title: 'Cookie 检测有效',
    detail: (d) => `${str(d.platform)}:${str(d.account)} Cookie 检测通过`,
  },
  cookie_check_invalid: {
    severity: 'warning',
    title: 'Cookie 检测无效',
    detail: (d) => str(d.reason) || `${str(d.platform)}:${str(d.account)} Cookie 已失效`,
  },
  calibration_divergent: {
    severity: 'warning',
    title: '校准数据差异',
    detail: (d) =>
      `OAuth/Cookie 数据差异 ${str(d.max_diff_pct ?? '?')}${
        d.diff_threshold !== undefined ? `%（阈值 ${str(d.diff_threshold)}%）` : '%'
      }`,
  },
  calibration_both_failed: {
    severity: 'error',
    title: '校准双源均失败',
    detail: (d) => str(d.error) || `记录 ${str(d.record_id)} 双源校准失败`,
  },
  // ---- 已知扩展事件 ----
  cookie_health_report: {
    severity: 'warning',
    title: 'Cookie 池健康报告',
    detail: (d) => `总计 ${str(d.total ?? 0)}，有效 ${str(d.valid ?? 0)}，失效 ${str(d.invalid ?? 0)}`,
  },
  alert_cookie_pool_low: {
    severity: 'warning',
    title: 'Cookie 池可用率过低',
    detail: (d) => `平台 ${str(d.platform)} 有效率 ${str(d.valid_rate ?? '?')}（${str(d.valid ?? '?')}/${str(d.total ?? '?')}）`,
  },
  competitor_new_content: {
    severity: 'info',
    title: '竞品新内容监测',
    detail: (d) => `创作者 ${str(d.creator_id)} 新增内容 ${str(d.new_content_count ?? 0)} 条`,
  },
  cookie_refresh_needed: {
    severity: 'warning',
    title: 'Cookie 需刷新',
    detail: (d) => `${str(d.platform)}:${str(d.account)} 已生成刷新二维码，待运营扫码`,
  },
};

@Injectable()
export class EventStreamConsumerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EventStreamConsumerService.name);

  /** 平滑停机标志 */
  private stopping = false;
  /** 消费者组是否已确认存在 */
  private groupReady = false;
  /** 主读循环 promise（OnModuleDestroy await 在途批） */
  private loopPromise: Promise<void> | null = null;
  /** XAUTOCLAIM 定时器句柄 */
  private claimTimer: ReturnType<typeof setInterval> | null = null;
  /** 配置缺失时的重建定时器 */
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  /** Redis 客户端（惰性创建） */
  private redis: StreamRedisLike | null = null;
  /** 读循环连续错误次数（退避用） */
  private consecutiveErrors = 0;

  /** 消息 id → 已尝试次数（进程内生命周期；重启后清零重新计数） */
  private readonly attempts = new Map<string, number>();

  /** 指标计数器（getStats 暴露） */
  private readonly consumedTotal = { value: 0 };
  private readonly ackedTotal = { value: 0 };
  private readonly abandonedTotal = { value: 0 };
  private readonly unknownTypeTotal = { value: 0 };

  constructor(
    private readonly webhookReceiver: WebhookReceiverService,
    private readonly configService: ConfigService,
    @Optional() @Inject(COOKIE_STREAM_REDIS_OVERRIDE)
    private readonly redisOverride?: StreamRedisLike,
  ) {}

  /**
   * 同步启动钩子：后台异步拉起消费循环，绝不阻断进程启动
   * （区别于 HTTP Webhook 主链路的全局 fail-closed）。
   */
  onModuleInit(): void {
    this.logger.log(
      `Redis Stream 消费者初始化: stream=${COOKIE_EVENT_STREAM_KEY} group=${COOKIE_EVENT_STREAM_GROUP}`,
    );
    void this.start();
  }

  /**
   * 平滑停机：置 stopping 标志 → 停调度器 → await 在途批 → 关闭连接。
   * 在途 XREADGROUP 最长 READ_BLOCK_MS(5s) 后自然返回。
   */
  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    if (this.claimTimer) {
      clearInterval(this.claimTimer);
      this.claimTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    await this.loopPromise?.catch(() => undefined);
    if (this.redis) {
      try {
        await this.redis.quit();
      } catch {
        this.redis.disconnect();
      }
      this.redis = null;
    }
    this.logger.log('Redis Stream 消费者已停止');
  }

  /**
   * 消费滞后估算：XLEN − 已 ACK 总数（近似值，Stream 受 maxlen≈10000 裁剪影响会低估）。
   * Redis 不可用时返回 -1（metrics 侧应视为无效采样）。
   */
  async getLag(): Promise<number> {
    if (!this.redis) return -1;
    try {
      const xlen = await this.redis.xlen(COOKIE_EVENT_STREAM_KEY);
      return Math.max(0, xlen - this.ackedTotal.value);
    } catch {
      return -1;
    }
  }

  /** 运行指标快照（供 metrics 模块聚合） */
  getStats(): {
    consumedTotal: number;
    ackedTotal: number;
    abandonedTotal: number;
    unknownTypeTotal: number;
    running: boolean;
  } {
    return {
      consumedTotal: this.consumedTotal.value,
      ackedTotal: this.ackedTotal.value,
      abandonedTotal: this.abandonedTotal.value,
      unknownTypeTotal: this.unknownTypeTotal.value,
      running: !this.stopping && this.loopPromise !== null,
    };
  }

  // -------------------- 内部实现 --------------------

  /** 后台启动：建连接 → 起读循环 → 起 XAUTOCLAIM 调度 */
  private async start(): Promise<void> {
    if (!this.acquireClient()) {
      this.scheduleClientRebuild();
      return;
    }
    this.loopPromise = this.runLoop();
    const claimIntervalMs = this.configService.get<number>(
      'COOKIE_AUTO_STREAM_CLAIM_INTERVAL_MS',
      CLAIM_INTERVAL_MS_DEFAULT,
    );
    if (claimIntervalMs > 0) {
      this.claimTimer = setInterval(() => {
        void this.reclaimPendingMessages().catch((err: unknown) => {
          this.logger.warn(`XAUTOCLAIM 调度异常: ${(err as Error).message}`);
        });
      }, claimIntervalMs);
      this.claimTimer.unref?.();
    }
  }

  /** 创建 Redis 客户端（测试可注入覆盖；配置缺失返回 false 并 ERROR 日志，不抛错不断进程） */
  private acquireClient(): boolean {
    if (this.redisOverride) {
      this.redis = this.redisOverride;
      return true;
    }
    try {
      const redis = new Redis({
        ...buildRedisOptions(this.configService),
        // 消费者要求无限重连（定时重连语义），覆盖工厂默认的 3 次即止策略
        retryStrategy: (times: number) => Math.min(times * 1000, 10_000),
      });
      redis.on('error', (err: Error) => {
        // 连接层错误统一 ERROR（生产 fail-closed 观测点），由循环退避承担重试
        this.logger.error(`[EventStreamConsumer] Redis 连接错误: ${err.message}`);
      });
      this.redis = redis;
      return true;
    } catch (err) {
      this.logger.error(
        `[EventStreamConsumer] Redis 客户端创建失败（30s 后重试，进程不退出）: ${(err as Error).message}`,
      );
      return false;
    }
  }

  /** 配置级失败（如 REDIS_URL 缺失）的定时重建 */
  private scheduleClientRebuild(): void {
    if (this.stopping || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.stopping) return;
      if (this.acquireClient()) {
        this.loopPromise = this.runLoop();
      } else {
        this.scheduleClientRebuild();
      }
    }, 30_000);
    this.reconnectTimer.unref?.();
  }

  /** 幂等创建消费者组（BUSYGROUP 忽略）；首次创建以 '0' 起始消费历史积压 */
  private async ensureGroup(): Promise<boolean> {
    if (!this.redis) return false;
    try {
      await this.redis.xgroup(
        'CREATE',
        COOKIE_EVENT_STREAM_KEY,
        COOKIE_EVENT_STREAM_GROUP,
        '0',
        'MKSTREAM',
      );
      this.logger.log(`消费者组已创建: ${COOKIE_EVENT_STREAM_GROUP}（起始 0-0）`);
    } catch (err) {
      const msg = (err as Error).message ?? '';
      if (!/BUSYGROUP/i.test(msg)) {
        this.logger.error(`XGROUP CREATE 失败: ${msg}`);
        return false;
      }
    }
    this.groupReady = true;
    return true;
  }

  /** 主读循环：XREADGROUP BLOCK 5000 COUNT 50，逐条顺序处理（保序：started 先于 success） */
  private async runLoop(): Promise<void> {
    while (!this.stopping) {
      try {
        if (!this.groupReady) {
          this.groupReady = await this.ensureGroup();
          if (!this.groupReady) {
            await this.sleep(LOOP_BACKOFF_MAX_MS);
            continue;
          }
        }
        const res = (await this.redis!.xreadgroup(
          'GROUP',
          COOKIE_EVENT_STREAM_GROUP,
          this.getConsumerName(),
          'COUNT',
          READ_COUNT,
          'BLOCK',
          READ_BLOCK_MS,
          'STREAMS',
          COOKIE_EVENT_STREAM_KEY,
          '>',
        )) as [string, [string, string[]][]][] | null;

        if (this.stopping) break;
        this.consecutiveErrors = 0;
        if (!res) {
          // 空读退避：防止 mock/竞态场景下的零开销忙旋（见 READ_IDLE_BACKOFF_MS 注释）
          await this.sleep(READ_IDLE_BACKOFF_MS);
          continue;
        }

        for (const [, entries] of res) {
          for (const [id, rawFields] of entries) {
            if (this.stopping) break;
            await this.processEntry(id, rawFields);
          }
        }
      } catch (err) {
        if (this.stopping) break;
        this.consecutiveErrors += 1;
        this.groupReady = false;
        this.logger.error(
          `[EventStreamConsumer] 读循环异常（第 ${this.consecutiveErrors} 次，将退避重试）: ${(err as Error).message}`,
        );
        await this.sleep(Math.min(this.consecutiveErrors * 500, LOOP_BACKOFF_MAX_MS));
      }
    }
  }

  /**
   * 重投调度：XAUTOCLAIM 空闲超过阈值（默认 5min）的 pending 消息到本消费者名下重投，
   * 覆盖两类场景：本进程处理失败未 ACK 的重试、消费者崩溃遗留的孤儿消息。
   */
  private async reclaimPendingMessages(): Promise<void> {
    if (this.stopping || !this.redis || !this.groupReady) return;
    const idleMs = this.configService.get<number>(
      'COOKIE_AUTO_STREAM_CLAIM_IDLE_MS',
      CLAIM_IDLE_MS_DEFAULT,
    );
    let cursor = '0-0';
    let scanned = 0;
    do {
      const res = (await this.redis.xautoclaim(
        COOKIE_EVENT_STREAM_KEY,
        COOKIE_EVENT_STREAM_GROUP,
        this.getConsumerName(),
        idleMs,
        cursor,
        'COUNT',
        READ_COUNT,
      )) as [string, [string, string[]][]] | [string, [string, string[]][], string[]];

      cursor = res?.[0] ?? '0-0';
      const entries = res?.[1] ?? [];
      for (const [id, rawFields] of entries) {
        if (this.stopping) return;
        await this.processEntry(id, rawFields);
      }
      scanned += entries.length;
    } while (cursor !== '0-0' && !this.stopping && scanned < 1000);

    if (scanned > 0) {
      this.logger.log(`XAUTOCLAIM 重投完成: ${scanned} 条 pending 消息`);
    }
  }

  /**
   * 单条消息处理：解析 → 类型映射 → 组装 WebhookPayload → 复用接收端处理。
   * 成功/放弃均 XACK；中间失败不 ACK，留待 XAUTOCLAIM 重投。
   */
  private async processEntry(id: string, rawFields: string[]): Promise<void> {
    const entry = this.parseEntry(id, rawFields);
    if (!entry) {
      // 结构损坏的消息无法修复，直接 ACK 丢弃（否则永久占用 PEL 且每次重投都失败）
      this.logger.error(`[EventStreamConsumer] 消息结构无法解析，丢弃: id=${id}`);
      await this.ack(id);
      return;
    }

    this.consumedTotal.value += 1;
    const attempt = (this.attempts.get(id) ?? 0) + 1;
    try {
      const payload = this.buildPayload(entry);
      await this.webhookReceiver.handleWebhook(payload);
      this.attempts.delete(id);
      await this.ack(id);
    } catch (err) {
      if (attempt >= MAX_ATTEMPTS) {
        this.attempts.delete(id);
        this.abandonedTotal.value += 1;
        this.logger.error(
          `[EventStreamConsumer] 消息处理失败 ${MAX_ATTEMPTS} 次，放弃并入 fallback 统计: id=${id} type=${entry.type} error=${(err as Error).message}`,
        );
        await this.ack(id);
      } else {
        this.attempts.set(id, attempt);
        this.logger.warn(
          `[EventStreamConsumer] 消息处理失败（${attempt}/${MAX_ATTEMPTS}），留 PEL 待重投: id=${id} type=${entry.type} error=${(err as Error).message}`,
        );
      }
    }
  }

  private async ack(id: string): Promise<void> {
    try {
      await this.redis!.xack(COOKIE_EVENT_STREAM_KEY, COOKIE_EVENT_STREAM_GROUP, id);
      this.ackedTotal.value += 1;
    } catch (err) {
      // ACK 失败会导致重投后靠接收端幂等去重兜底，这里只记日志
      this.logger.warn(`XACK 失败（将由重投 + 接收端幂等兜底）: id=${id} error=${(err as Error).message}`);
    }
  }

  /** 解析 entry 字段（RESP2 扁平数组 ['type', v, 'data', v, 'timestamp', v]） */
  private parseEntry(id: string, rawFields: string[]): StreamEntry | null {
    try {
      const fields: Record<string, string> = {};
      if (Array.isArray(rawFields)) {
        for (let i = 0; i + 1 < rawFields.length; i += 2) {
          fields[String(rawFields[i])] = String(rawFields[i + 1]);
        }
      }
      const type = fields.type;
      if (!type) {
        // 2026-08-26 现场取证：运行时收到的字段形态与单测不一致时可见
        this.logger.error(
          `[EventStreamConsumer] parseEntry 缺失 type 字段: id=${id} rawType=${typeof rawFields} sample=${JSON.stringify(rawFields)?.slice(0, 200)}`,
        );
        return null;
      }
      let data: Record<string, unknown> = {};
      if (fields.data) {
        const parsed: unknown = JSON.parse(fields.data);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          data = parsed as Record<string, unknown>;
        }
      }
      return { id, type, data, timestamp: fields.timestamp ?? '' };
    } catch {
      return null;
    }
  }

  /** kebab/snake 归一 + 映射表查询 */
  private resolveEventType(pythonType: string): {
    nestType: string;
    kind: 'mapped' | 'generic' | 'unknown';
  } {
    const normalized = pythonType.trim().toLowerCase().replace(/-/g, '_');
    const mapped = PYTHON_TYPE_TO_NEST[normalized];
    if (mapped) return { nestType: mapped, kind: 'mapped' };
    if (KNOWN_GENERIC_TYPES.has(normalized)) return { nestType: normalized, kind: 'generic' };
    return { nestType: normalized, kind: 'unknown' };
  }

  /** 组装 WebhookPayload（字段 shape 与 HTTP Webhook 契约对齐，复用同一处理/入库/去重链路） */
  private buildPayload(entry: StreamEntry): WebhookPayload {
    const normalized = normalizeKey(entry.type);
    const { nestType, kind } = this.resolveEventType(entry.type);
    if (kind === 'unknown') {
      this.unknownTypeTotal.value += 1;
      this.logger.warn(
        `[EventStreamConsumer] 未知事件类型，按原样透传入库: type=${entry.type} id=${entry.id}`,
      );
    } else if (kind === 'generic') {
      this.logger.debug(`扩展事件透传: type=${nestType}`);
    }

    const descriptor = EVENT_DESCRIPTORS[normalized] ?? {
      severity: 'warning' as const,
      title: `未映射事件: ${entry.type}`,
      detail: (d: Record<string, unknown>) => JSON.stringify(d).slice(0, DETAIL_MAX_LEN),
    };

    const d = entry.data;
    const platform = (VALID_PLATFORMS as readonly string[]).includes(str(d.platform))
      ? (str(d.platform) as WebhookPayload['platform'])
      // cookie-health-report 等跨平台聚合事件无 platform 字段，落审计哨兵值
      : ('unknown' as WebhookPayload['platform']);

    return {
      event_type: nestType,
      severity: descriptor.severity,
      task_id: typeof d.task_id === 'string' && d.task_id ? d.task_id : null,
      platform,
      account: typeof d.account === 'string' && d.account ? d.account : null,
      title: descriptor.title,
      detail: descriptor.detail(d).slice(0, DETAIL_MAX_LEN),
      data: d,
      occurred_at: this.resolveOccurredAt(d, entry.timestamp),
      // Stream 通道无 HMAC 签名环节（签名/防重放属 HTTP Webhook 专属契约）
      timestamp: Date.now(),
      nonce: `stream-${entry.id}`,
      signature: '',
    };
  }

  /** occurred_at 解析：优先 data.timestamp（ISO/秒），回退 entry timestamp（Unix 秒），再回退当前时间 */
  private resolveOccurredAt(data: Record<string, unknown>, rawTimestamp: string): string {
    const cand = data.timestamp;
    if (typeof cand === 'string' && !Number.isNaN(Date.parse(cand))) {
      return new Date(Date.parse(cand)).toISOString();
    }
    if (typeof cand === 'number' && Number.isFinite(cand)) {
      return new Date(cand < 1e12 ? cand * 1000 : cand).toISOString();
    }
    const sec = Number(rawTimestamp);
    if (Number.isFinite(sec) && sec > 0) {
      return new Date(sec * 1000).toISOString();
    }
    return new Date().toISOString();
  }

  private getConsumerName(): string {
    return this.configService.get<string>(
      'COOKIE_AUTO_STREAM_CONSUMER_NAME',
      `nest-${process.pid}`,
    );
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

/** 描述符查找用的归一化（kebab→snake），独立小函数避免重复内联 */
function normalizeKey(type: string): string {
  return type.trim().toLowerCase().replace(/-/g, '_');
}

/**
 * Python 侧实测事件样本（backend/python-services/cookie-auto，键 cookie-auto:events:webhook）：
 *
 *   XADD cookie-auto:events:webhook * type publish_success \
 *     data '{"task_id":"...","platform":"douyin","account":"...","success":true,
 *            "platform_content_id":"...","duration_ms":1234,"publish_source":"cookie",
 *            "timestamp":"2026-08-23T02:00:00.000Z"}' timestamp 1787500800
 *
 * 全量 type 取值（kebab/snake 混合）：publish_started | publish_success | publish_failed |
 *   cookie_check_invalid | crawl-completed | calibration_divergent | calibration_both_failed |
 *   cookie-health-report | alert-cookie-pool-low | competitor-new-content | cookie-refresh-needed
 */
