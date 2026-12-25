import { Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CookieEventEntity } from '../entities/cookie-event.entity';
import { PublishRecordEntity } from '../entities/publish-record.entity';
import { HttpClientService } from './http-client.service';
// 2026-08-23 P2：能力矩阵支持 system_settings 键值覆盖（兑现注释承诺）
import { SystemSettingEntity } from '../../settings/settings.entity';

/**
 * 降级触发原因枚举。
 */
export type FallbackReason =
  | 'oauth_failed' // OAuth 调用失败
  | 'oauth_retry_exhausted' // OAuth 重试耗尽
  | 'oauth_capability_gap' // OAuth 不支持该能力
  | 'oauth_data_divergent' // 数据差异超阈值（后台校准，不阻断）
  | 'user_forced' // 用户强制指定 Cookie
  | 'cookie_invalid' // Cookie 失效（不可降级，需重新登录）
  | 'platform_unsupported'; // 平台不支持（如视频号 OAuth 未开放）

/**
 * OAuth 能力边界配置。
 *
 * 设计意图：声明各平台 OAuth API 的能力边界，能力缺口直接走 Cookie。
 * 配置存储在 settings 表（key=oauth_capability），通过 ConfigService 5 分钟刷新。
 *
 * 信息时效: 截至 2026-07-27
 */
interface OAuthCapability {
  /** OAuth 是否支持发布 */
  publish: boolean;
  /** OAuth 是否支持搜索 */
  crawlSearch: boolean;
  /** OAuth 是否支持视频详情 */
  crawlDetail: boolean;
  /** OAuth 是否支持创作者主页 */
  crawlCreator: boolean;
  /** OAuth 是否支持评论原文 */
  crawlComments: boolean;
  /** OAuth 是否支持自己账号数据 */
  crawlSelfAnalytics: boolean;
  /** OAuth 是否支持竞品账号数据（永远 false，OAuth 仅能拉自己） */
  crawlCompetitor: boolean;
}

/** 未知平台合并覆盖时的全关缺省能力 */
const EMPTY_CAPABILITY: OAuthCapability = {
  publish: false,
  crawlSearch: false,
  crawlDetail: false,
  crawlCreator: false,
  crawlComments: false,
  crawlSelfAnalytics: false,
  crawlCompetitor: false,
};

/**
 * 智能分级降级策略服务。
 *
 * 设计意图：
 *   - 作为 OAuth 主链路 → Cookie 降级通道的决策中枢
 *   - 实现三层降级策略：
 *     1. OAuth 失败 → 立即重试 1 次 → 仍失败则降级到 Cookie（同步切换，用户无感）
 *     2. OAuth 能力缺口（如评论爬取）→ 直接走 Cookie
 *     3. 数据差异 >20% → 后台校准，不阻断主流程
 *   - 每次降级决策都记录到 cookie_events 表（审计可追溯）
 *   - 通过 OAuthCapability 配置声明各平台能力边界，避免无效的 OAuth 调用
 *   - 能力矩阵支持 system_settings(key=python_bridge_fallback_matrix) JSON 覆盖：
 *     启动加载 + 每 5 分钟刷新（2026-08-23 P2 兑现注释承诺）
 *
 * 不降级的场景：
 *   - Cookie 失效（需重新扫码登录，不能降级）
 *   - OAuth 与 Cookie 均不支持的能力
 *
 * 信息时效: 截至 2026-08-23
 */
@Injectable()
export class FallbackStrategyService implements OnModuleDestroy {
  private readonly logger = new Logger(FallbackStrategyService.name);
  private readonly maxOAuthRetry: number;
  private readonly divergentThresholdPct: number;

  /** system_settings 中能力矩阵覆盖 JSON 的 key */
  private static readonly MATRIX_SETTING_KEY = 'python_bridge_fallback_matrix';
  /** 运行期刷新间隔：5 分钟（与注释承诺一致） */
  private static readonly REFRESH_INTERVAL_MS = 5 * 60 * 1000;
  private refreshTimer: ReturnType<typeof setInterval> | null = null;

  /**
   * 各平台 OAuth 能力边界（静态默认值，可被 settings 表覆盖）。
   *
   * 双轨并行核心（P0-3 扩展）：覆盖 10 个平台的全能力矩阵。
   *
   * 截至 2026-07 平台开放能力（基于官方文档实测+社区反馈）：
   *   - 抖音：发布✓ / 搜索✓ / 详情✓ / 创作者主页✓ / 评论✗（OAuth 不返回原文）/ 竞品✗
   *   - 小红书：发布✓（部分账号）/ 搜索✗ / 详情✗ / 创作者主页✗ / 评论✗ / 竞品✗
   *   - 视频号：发布✗（未开放 OAuth 发布）/ 其他能力均✗
   *   - 快手：发布✓（快手开放平台）/ 搜索✗ / 详情✗ / 创作者✗ / 评论✗ / 竞品✗
   *   - B站：发布✓（B站创作者开放平台）/ 搜索✗ / 详情✗ / 创作者✗ / 评论✗ / 竞品✗
   *   - 微博：发布✓ / 搜索✓ / 详情✓ / 创作者✓ / 评论✓ / 自己✓ / 竞品✗（OAuth 最完整）
   *   - 知乎：发布✗（OAuth 仅支持回答/文章，不支持视频发布）/ 其他能力均✗
   *   - 贴吧：✗（无 OAuth 开放API）
   *   - 腾讯视频号：✗（同 wechat_channel，未开放）
   *   - 百度百家号：发布✓（百家号开放平台）/ 搜索✗ / 详情✗ / 创作者✗ / 评论✗ / 竞品✗
   *
   * 信息来源：各平台开放平台官方文档（截至 2026-07-28）
   * 待实测项：小红书 OAuth 发布能力对个人账号的支持范围
   *
   * 信息时效: 截至 2026-07-28
   */
  private readonly defaultOauthCapabilities: Record<string, OAuthCapability> = {
    // === OAuth 主链路平台 ===
    douyin: {
      publish: true,
      crawlSearch: true,
      crawlDetail: true,
      crawlCreator: true,
      crawlComments: false, // OAuth 不返回评论原文
      crawlSelfAnalytics: true,
      crawlCompetitor: false, // OAuth 仅能拉自己
    },
    xiaohongshu: {
      publish: true, // 部分账号支持
      crawlSearch: false,
      crawlDetail: false,
      crawlCreator: false,
      crawlComments: false,
      crawlSelfAnalytics: true,
      crawlCompetitor: false,
    },
    wechat_channel: {
      publish: false, // 未开放 OAuth 发布
      crawlSearch: false,
      crawlDetail: false,
      crawlCreator: false,
      crawlComments: false,
      crawlSelfAnalytics: false,
      crawlCompetitor: false,
    },
    kuaishou: {
      publish: true, // 快手开放平台
      crawlSearch: false,
      crawlDetail: false,
      crawlCreator: false,
      crawlComments: false,
      crawlSelfAnalytics: true,
      crawlCompetitor: false,
    },
    bilibili: {
      publish: true, // B站创作者开放平台
      crawlSearch: false,
      crawlDetail: false,
      crawlCreator: false,
      crawlComments: false,
      crawlSelfAnalytics: true,
      crawlCompetitor: false,
    },
    weibo: {
      publish: true, // 微博 OAuth 最完整
      crawlSearch: true,
      crawlDetail: true,
      crawlCreator: true,
      crawlComments: true, // 微博 OAuth 返回评论原文
      crawlSelfAnalytics: true,
      crawlCompetitor: false,
    },
    zhihu: {
      publish: false, // OAuth 仅支持回答/文章，不支持视频发布
      crawlSearch: false,
      crawlDetail: false,
      crawlCreator: false,
      crawlComments: false,
      crawlSelfAnalytics: false,
      crawlCompetitor: false,
    },
    tieba: {
      publish: false, // 贴吧无 OAuth 开放API
      crawlSearch: false,
      crawlDetail: false,
      crawlCreator: false,
      crawlComments: false,
      crawlSelfAnalytics: false,
      crawlCompetitor: false,
    },
    // === 别名/同义词 ===
    tencent: {
      // 同 wechat_channel（腾讯视频号）
      publish: false,
      crawlSearch: false,
      crawlDetail: false,
      crawlCreator: false,
      crawlComments: false,
      crawlSelfAnalytics: false,
      crawlCompetitor: false,
    },
    baijiahao: {
      publish: true, // 百家号开放平台
      crawlSearch: false,
      crawlDetail: false,
      crawlCreator: false,
      crawlComments: false,
      crawlSelfAnalytics: true,
      crawlCompetitor: false,
    },
    // === 别名映射（保证 shouldUseCookieDirectly 调用方传任何别名都能命中） ===
    xhs: { publish: true, crawlSearch: false, crawlDetail: false, crawlCreator: false, crawlComments: false, crawlSelfAnalytics: true, crawlCompetitor: false },
  };

  /** 当前生效的能力矩阵（默认矩阵 + system_settings 覆盖合并结果） */
  private oauthCapabilities: Record<string, OAuthCapability>;

  constructor(
    private readonly configService: ConfigService,
    private readonly httpClient: HttpClientService,
    @InjectRepository(CookieEventEntity)
    private readonly eventRepo: Repository<CookieEventEntity>,
    @InjectRepository(PublishRecordEntity)
    private readonly publishRepo: Repository<PublishRecordEntity>,
    // 可选注入：CookieBridgeModule 已注册 SystemSettingEntity 仓库；
    // 单测/降级场景缺失时保持默认矩阵（向后兼容）
    @Optional() private readonly settingRepo?: Repository<SystemSettingEntity>,
  ) {
    this.maxOAuthRetry = this.configService.get<number>('COOKIE_OAUTH_MAX_RETRY', 1);
    this.divergentThresholdPct = this.configService.get<number>(
      'COOKIE_DIVERGENT_THRESHOLD_PCT',
      20,
    );
    this.oauthCapabilities = { ...this.defaultOauthCapabilities };
  }

  /**
   * 启动时加载 settings 覆盖，并每 5 分钟刷新一次
   * （兑现类注释"配置存储在 settings 表…5 分钟刷新"的承诺）
   */
  async onModuleInit(): Promise<void> {
    await this.refreshCapabilityMatrix();
    if (this.settingRepo) {
      this.refreshTimer = setInterval(() => {
        void this.refreshCapabilityMatrix();
      }, FallbackStrategyService.REFRESH_INTERVAL_MS);
      // 不阻止进程退出
      this.refreshTimer.unref?.();
    }
  }

  onModuleDestroy(): void {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
  }

  /**
   * 从 system_settings(key=python_bridge_fallback_matrix) 读取 JSON 覆盖默认矩阵。
   * 格式：{ "<platform>": { publish?: boolean, crawlSearch?: boolean, ... } }，
   * 仅覆盖出现的字段；读不到/解析失败一律保留当前矩阵（fail-open 到默认值）。
   */
  private async refreshCapabilityMatrix(): Promise<void> {
    if (!this.settingRepo) return;
    try {
      const row = await this.settingRepo.findOne({
        where: { key: FallbackStrategyService.MATRIX_SETTING_KEY },
      });
      if (!row || !row.value) {
        this.oauthCapabilities = { ...this.defaultOauthCapabilities };
        return;
      }
      const patch = JSON.parse(row.value) as Record<string, Partial<OAuthCapability>>;
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
        this.logger.warn('python_bridge_fallback_matrix 配置格式非法，沿用默认能力矩阵');
        this.oauthCapabilities = { ...this.defaultOauthCapabilities };
        return;
      }
      const merged: Record<string, OAuthCapability> = { ...this.defaultOauthCapabilities };
      for (const [platform, override] of Object.entries(patch)) {
        if (!override || typeof override !== 'object') continue;
        merged[platform] = {
          ...(merged[platform] ?? EMPTY_CAPABILITY),
          ...override,
        };
      }
      this.oauthCapabilities = merged;
      this.logger.log(
        `OAuth 能力矩阵已从 settings 刷新（覆盖平台: ${Object.keys(patch).join(', ') || '无'}）`,
      );
    } catch (err) {
      this.logger.error(`刷新 OAuth 能力矩阵失败，沿用现有矩阵: ${(err as Error).message}`);
    }
  }

  /**
   * 判断给定平台+操作是否需要直接走 Cookie（OAuth 能力缺口）。
   */
  shouldUseCookieDirectly(
    platform: string,
    operation: 'publish' | 'crawl_search' | 'crawl_detail' | 'crawl_creator' | 'crawl_comments' | 'crawl_self' | 'crawl_competitor',
  ): boolean {
    const cap = this.oauthCapabilities[platform];
    if (!cap) return true; // 未知平台，默认走 Cookie

    switch (operation) {
      case 'publish': return !cap.publish;
      case 'crawl_search': return !cap.crawlSearch;
      case 'crawl_detail': return !cap.crawlDetail;
      case 'crawl_creator': return !cap.crawlCreator;
      case 'crawl_comments': return !cap.crawlComments;
      case 'crawl_self': return !cap.crawlSelfAnalytics;
      case 'crawl_competitor': return !cap.crawlCompetitor;
      default: return true;
    }
  }

  /**
   * OAuth 失败后决定是否降级到 Cookie。
   *
   * 决策矩阵：
   *   - OAuth 重试次数 < maxOAuthRetry → 返回 retry（立即重试）
   *   - OAuth 重试耗尽 → 返回 fallback（降级到 Cookie）
   *   - Cookie 也无效 → 返回 give_up（无法降级）
   */
  async decideFallbackOnOAuthFailure(params: {
    platform: string;
    account: string;
    taskId: string;
    oauthRetryCount: number;
    oauthError: string;
  }): Promise<{ action: 'retry' | 'fallback' | 'give_up'; reason: FallbackReason }> {
    const { platform, account, taskId, oauthRetryCount, oauthError } = params;

    // 1. OAuth 还能重试
    if (oauthRetryCount < this.maxOAuthRetry) {
      this.logger.warn(
        `OAuth 失败，准备重试: task=${taskId} retry=${oauthRetryCount}/${this.maxOAuthRetry} error=${oauthError}`,
      );
      return { action: 'retry', reason: 'oauth_failed' };
    }

    // 2. OAuth 重试耗尽，检查 Cookie 是否可用
    try {
      const cookieCheck = await this.httpClient.checkCookie({
        platform,
        account,
        force_refresh: false,
      });

      if (cookieCheck.valid) {
        this.logger.warn(
          `OAuth 重试耗尽，降级到 Cookie: task=${taskId} account=${account}`,
        );
        await this._recordFallbackEvent({
          platform,
          account,
          taskId,
          reason: 'oauth_retry_exhausted',
          detail: `OAuth 失败 ${oauthRetryCount + 1} 次后降级到 Cookie。最后错误: ${oauthError}`,
        });
        return { action: 'fallback', reason: 'oauth_retry_exhausted' };
      }

      // Cookie 也无效，无法降级
      this.logger.error(
        `OAuth 与 Cookie 均不可用: task=${taskId} account=${account} cookie_status=${cookieCheck.status}`,
      );
      await this._recordFallbackEvent({
        platform,
        account,
        taskId,
        reason: 'cookie_invalid',
        detail: `OAuth 失败且 Cookie 无效（status=${cookieCheck.status}），无法降级。需重新扫码登录。`,
      });
      return { action: 'give_up', reason: 'cookie_invalid' };
    } catch (err) {
      // Cookie 检测本身失败，假设 Cookie 不可用
      this.logger.error(
        `Cookie 检测失败，无法降级: task=${taskId} error=${(err as Error).message}`,
      );
      return { action: 'give_up', reason: 'cookie_invalid' };
    }
  }

  /**
   * 判断数据差异是否超阈值（触发后台校准告警）。
   *
   * 注意：数据差异不阻断主流程，仅记录告警。
   */
  isDataDivergent(oauthData: Record<string, number>, cookieData: Record<string, number>): {
    divergent: boolean;
    maxDiffPct: number;
    diffDetails: Record<string, { oauth: number; cookie: number; diff_pct: number }>;
  } {
    const diffDetails: Record<string, { oauth: number; cookie: number; diff_pct: number }> = {};
    let maxDiffPct = 0;

    for (const key of Object.keys(oauthData)) {
      const oauthVal = oauthData[key] ?? 0;
      const cookieVal = cookieData[key] ?? 0;
      if (oauthVal === 0 && cookieVal === 0) continue;

      const base = Math.max(oauthVal, cookieVal);
      const diffPct = base === 0 ? 0 : Math.abs(oauthVal - cookieVal) / base * 100;
      diffDetails[key] = { oauth: oauthVal, cookie: cookieVal, diff_pct: Math.round(diffPct * 100) / 100 };
      if (diffPct > maxDiffPct) maxDiffPct = diffPct;
    }

    return {
      divergent: maxDiffPct > this.divergentThresholdPct,
      maxDiffPct: Math.round(maxDiffPct * 100) / 100,
      diffDetails,
    };
  }

  /**
   * 获取 OAuth 能力边界（供前端展示或调试用）。
   */
  getOAuthCapability(platform: string): OAuthCapability | null {
    return this.oauthCapabilities[platform] ?? null;
  }

  /**
   * 记录降级触发事件到 cookie_events 表。
   */
  private async _recordFallbackEvent(params: {
    platform: string;
    account: string;
    taskId: string;
    reason: FallbackReason;
    detail: string;
  }): Promise<void> {
    try {
      const event = this.eventRepo.create({
        eventType: 'fallback_triggered',
        severity: 'critical',
        platform: params.platform as CookieEventEntity['platform'],
        accountName: params.account,
        taskId: params.taskId,
        title: `降级触发: ${params.reason}`,
        detail: params.detail,
        metadata: { reason: params.reason },
        occurredAt: new Date(),
      });
      await this.eventRepo.save(event);
    } catch (err) {
      this.logger.error(`降级事件记录失败: ${(err as Error).message}`);
    }
  }
}
