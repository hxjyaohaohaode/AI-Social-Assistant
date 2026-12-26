import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import { ScheduleModule } from '@nestjs/schedule';
import { APP_GUARD, APP_INTERCEPTOR, APP_FILTER } from '@nestjs/core';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';
import { getDatabaseConfig } from './config/database.config';
import { BullModule } from '@nestjs/bullmq';
import { QueueModule } from './queue/queue.module';
import { AuthModule } from './modules/auth/auth.module';
import { AdminUserModule } from './modules/admin/admin-user.module';
import { UsersModule } from './modules/users/users.module';
import { ContentModule } from './modules/content/content.module';
import { AiModule } from './modules/ai/ai.module';
import { MatrixModule } from './modules/matrix/matrix.module';
import { CollectionModule } from './modules/collection/collection.module';
import { PublishModule } from './modules/publish/publish.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { AssetsModule } from './modules/assets/assets.module';
import { NotificationModule } from './modules/notification/notification.module';
import { SchedulerModule } from './modules/scheduler/scheduler.module';
import { CustomThrottlerGuard } from './common/guards/throttle.guard';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { PermissionGuard } from './modules/auth/guards/permission.guard';
import { CircuitBreakerModule } from './common/circuit-breaker/circuit-breaker.module';
import { CircuitBreakerInterceptor } from './common/circuit-breaker/circuit-breaker.interceptor';
import { LockModule } from './common/lock/lock.module';
import { RedisModule } from './common/redis/redis.module';
import { ApiKeysModule } from './modules/api-keys/api-keys.module';
import { SettingsModule } from './modules/settings/settings.module';
import { SearchModule } from './modules/search/search.module';
import { LeadEngineModule } from './modules/lead-engine/lead-engine.module';
import { ChatProxyModule } from './modules/chat-proxy/chat-proxy.module';
import { PlatformAdapterModule } from './modules/platform-adapter/platform-adapter.module';
import { FeedbackLoopModule } from './modules/feedback-loop/feedback-loop.module';
import { TopicPlannerModule } from './modules/topic-planner/topic-planner.module';
import { ReviewModule } from './modules/review/review.module';
import { SpriteAssistantModule } from './modules/sprite-assistant/sprite-assistant.module';
import { ModelConfigModule } from './modules/model-config/model-config.module';
import { AiStudioModule } from './modules/ai-studio/ai-studio.module';
import { CustomerFollowupModule } from './modules/customer-followup/customer-followup.module';
import { CustomerServiceModule } from './modules/customer-service/customer-service.module';
import { AutoReviewModule } from './modules/auto-review/auto-review.module';
import { ScrmModule } from './modules/scrm/scrm.module';
import { SmartAssetLibraryModule } from './modules/smart-asset-library/smart-asset.module';
import { ConversionTrackingModule } from './modules/conversion-tracking/conversion-tracking.module';
import { AuditLogModule } from './common/audit/audit-log.module';
import { AuditLogInterceptor } from './common/interceptors/audit-log.interceptor';
import { CompetitorMonitorModule } from './modules/competitor-monitor/competitor-monitor.module';
import { MatrixMonitorModule } from './modules/matrix-monitor/matrix-monitor.module';
import { DataExportModule } from './modules/data-export/data-export.module';
import { RealtimeModule } from './modules/realtime/realtime.module';
import { RecycleBinModule } from './common/recycle-bin/recycle-bin.module';
import { FallbackModule } from './common/fallback/fallback.module';
import { ErrorFallbackMiddleware } from './common/middleware/error-fallback.middleware';
import { MiddlewareConsumer, NestModule } from '@nestjs/common';
// 漏洞4修复：全局输入净化（XSS 过滤 + SQL 注入检测）
import { SecurityModule } from './common/security/security.module';
import { XssSanitizerInterceptor } from './common/security/xss-sanitizer.interceptor';
// 性能优化：全局缓存模块（@Cacheable / @CacheEvict 装饰器 + CacheService）
import { CacheModule } from './common/cache/cache.module';
// Cookie 桥接层模块：NestJS 主项目与 Python Cookie 子系统之间的统一桥接
// 提供 HTTP API + Spawn 子进程双通道 + HMAC Webhook 签名验证 + 智能分级降级
// 依赖 HttpModule + NotificationModule + REDIS_CLIENT（@Global）
import { CookieBridgeModule } from './modules/cookie-bridge/cookie-bridge.module';
// P1-10.3：对象存储模块（@Global）— 阿里云 OSS 真实上传，缺失配置启动即失败
import { StorageModule } from './modules/storage/storage.module';
// 平台能力注册表（Task 2.1）：GET /api/capabilities，前端依真实后端能力动态启用/隐藏入口
import { CapabilitiesModule } from './modules/capabilities/capabilities.module';
// 前端性能指标接收端（Task 2.3 / M-04）：POST /api/metrics/route-performance、
// /api/metrics/web-vitals 落库 + GET /api/metrics/overview 聚合（P95/慢路由TopN）
import { MetricsModule } from './modules/metrics/metrics.module';
import { buildRedisOptions } from './config/redis.config';
import { HealthController } from './health.controller';

/**
 * V5 精简版 AppModule
 *
 * 重构说明（2026-07-18）：
 * - 从 60+ module 精简到 ~30 核心模块
 * - 砍掉 V4 边缘模块：tenant, organization, live-script, live-commerce, live-data,
 *   sentiment, crisis-pr, brand-health, community, moments, fission, customer-journey,
 *   revenue, commission, finance, withdrawal, invoice, contract, agent-market,
 *   agent-orchestration, agent-training, developer-tools, growth, customer-success,
 *   open-api, app-market, plugin, webhook, developer-docs, cross-border, creator-economy,
 *   data-platform, legal, geo-optimizer, smart-scheduler, attribution, optimization-engine
 * - 保留核心闭环：内容创作 → 矩阵发布 → 数据采集 → 选题规划
 * - 保留客户中心：lead-engine + customer-followup + customer-service + scrm
 */
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '../.env'],
    }),
    TypeOrmModule.forRootAsync({
      useFactory: getDatabaseConfig,
      inject: [ConfigService],
    }),
    ThrottlerModule.forRoot([
      {
        // GET 请求限流：300/分钟（读操作频率高，放宽）
        name: 'get',
        ttl: 60000,
        limit: 300,
      },
      {
        // POST/PUT/DELETE 请求限流：100/分钟（写操作风险高，收紧）
        name: 'mutate',
        ttl: 60000,
        limit: 100,
      },
    ]),
    ScheduleModule.forRoot(),
    BullModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        connection: buildRedisOptions(config),
      }),
    }),
    CircuitBreakerModule,
    LockModule,
    // 业务通用 Redis 客户端（@Global）：从 REDIS_URL 读取连接，fail-closed
    // 用于 P0-07 webhook 防重放 / P0-08 OAuth state 一次性 nonce / P1-07 refresh token 黑名单
    // 与 BullModule 的 Redis 配置独立，避免队列容错降级影响业务关键路径
    RedisModule,
    QueueModule,
    // 审计日志模块：持久化 CUD 操作到 audit_log 表，由 AuditLogInterceptor 自动触发
    AuditLogModule,
    // ───── 核心业务模块 ─────
    AuthModule,
    AdminUserModule,
    UsersModule,
    ContentModule,
    AiModule,
    MatrixModule,
    CollectionModule,
    PublishModule,
    AnalyticsModule,
    AssetsModule,
    NotificationModule,
    SchedulerModule,
    ApiKeysModule,
    SettingsModule,
    SearchModule,
    LeadEngineModule,
    ChatProxyModule,
    PlatformAdapterModule,
    FeedbackLoopModule,
    TopicPlannerModule,
    ReviewModule,
    SpriteAssistantModule,
    // 模型配置中心：提供商配置、路由策略、故障切换、成本看板、配额管理、调用日志
    // 已通过 AiModule 间接导入，此处显式注册以确保控制器路由在根模块可用
    ModelConfigModule,
    // AI 创作工作室：统一生成入口、历史记录、余额查询、TTS 合成
    // 依赖 AiModule 提供的 Provider 与 ApiKeysModule 的密钥管理
    AiStudioModule,
    // 自动审片模块（五维度评分 + 报告持久化）
    AutoReviewModule,
    // 客户跟进模块（任务管理 + AI 话术生成 + 沟通记录 + 转化追踪）
    // 合并说明：原 follow-up 模块（转化跟进）已并入，funnel/today 接口迁移至本模块
    CustomerFollowupModule,
    // 智能客服模块（多平台消息聚合 + AI 自动回复 + 人工接管切换）
    // 合并说明：原 ai-customer-service 模块已并入，路由冲突已解决
    CustomerServiceModule,
    // 企微 SCRM（外部联系人+员工+会话存档+客户继承+客户标签+客户画像）
    ScrmModule,
    // 智能素材库（素材上传+AI识别+聚类+关系+语义搜索+回收站）
    SmartAssetLibraryModule,
    // 转化追踪模块（转化事件+LTV+漏斗分析+复购分析）
    ConversionTrackingModule,
    // 实时推送模块（@Global）：WebSocket /realtime 命名空间 + 用户/角色房间
    // 全局注册后，其他模块直接注入 RealtimeService 即可推送事件
    RealtimeModule,
    // 通用回收站模块（@Global）：所有业务实体的软删除统一归档
    // 提供 RecycleBinService + RecycleBinController + 定时清理任务
    RecycleBinModule,
    // ───── 第三批扩展模块（2026-07-19）─────
    // 竞品监测模块：账号监测 + 内容抓取（复用 PlatformAdapter）+ AI 策略反推（DeepSeek）+ 舆情预警定时任务
    CompetitorMonitorModule,
    // 账号矩阵业务健康度诊断（与 matrix 模块的 infra 健康度解耦）
    //   - matrix 模块：Cookie/Token 有效性（基础设施层）
    //   - matrix-monitor 模块：内容/互动/增长/一致性/风险五维度（业务层）
    //   - @Cron('0 8 * * *') 每日 8 点自动诊断所有 active 账号
    MatrixMonitorModule,
    // 数据导出模块（@Global）：CSV/Excel/JSON 全量备份与恢复
    //   - 复用 AnalyticsService 提供看板导出能力
    //   - exceljs 4.4.0 生成 Excel，CSV 手写 RFC 4180 兼容
    DataExportModule,
    // 兜底服务模块（@Global）：网络异常降级 + 数据查询降级
    // 提供 NetworkFallbackService + DataFallbackService
    FallbackModule,
    // 漏洞4修复：安全模块（@Global）—— 输入净化服务 + XSS 拦截器
    // 提供 InputSanitizerService（XSS 过滤 + SQL 注入检测）+ XssSanitizerInterceptor
    SecurityModule,
    // 性能优化：缓存模块（@Global）—— 内存 TTL 缓存 + @Cacheable / @CacheEvict 装饰器
    // 提供 CacheService（get/set/del/clear/getOrLoad）+ CacheInterceptor（自动处理装饰器）
    CacheModule,
    // Cookie 桥接层模块：OAuth 主链路的数据校准/降级补位通道
    //   - HTTP API（主）+ spawn 子进程（备用）双通道调用 Python Cookie 子系统
    //   - HMAC-SHA256 + Timestamp + Nonce 签名验证 Webhook 回调
    //   - 智能分级降级：OAuth 失败 → 重试 1 次 → 降级 Cookie；OAuth 能力缺口直接走 Cookie
    //   - 数据校准：发布后 24h 内每小时对比 OAuth vs Cookie 数据，差异 >20% 触发告警
    //   - 共享主项目 PostgreSQL + Redis（不创建独立数据库）
    // 信息时效: 截至 2026-07-27
    CookieBridgeModule,
    // P1-10.3：对象存储模块（@Global）— 阿里云 OSS 真实上传，缺失配置启动即失败
    // 设计意图：替换原 smart-asset-library 中 uploadToOSS 返回 null 的占位逻辑
    StorageModule,
    // 平台能力注册表（Task 2.1）：静态声明各平台/供应商显式未实现能力，
    // 前端启动拉取一次，对未开放入口禁用并标注原因，替代点击后 501
    CapabilitiesModule,
    // 前端性能指标接收端（Task 2.3 / M-04）
    MetricsModule,
  ],
  controllers: [HealthController],
  providers: [
    // 全局异常过滤器：统一友好化错误响应 { code, message, data: null }
    // （2026-08-23 P2 去重：唯一异常过滤器；旧 http-exception.filter.ts 已删除）
    {
      provide: APP_FILTER,
      useClass: GlobalExceptionFilter,
    },
    // ───── 全局 Guard 注册顺序（实际执行顺序 = 声明顺序，勿调整）─────
    // ① CustomThrottlerGuard（限流）→ ② JwtAuthGuard（认证）→ ③ PermissionGuard（鉴权）
    // 设计意图：先限流挡住滥用流量，再认证身份，最后按权限码做访问控制
    {
      provide: APP_GUARD,
      useClass: CustomThrottlerGuard,
    },
    // JwtAuthGuard 全局注册：所有 Controller 默认需要 JWT 认证
    // 标注 @Public() 的接口（auth/login、auth/register、oauth/callback 等）公开访问
    // JwtAuthGuard.canActivate 内部已实现 @Public 装饰器检测逻辑
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    // PermissionGuard 全局注册（漏洞1修复）：在 JwtAuthGuard 之后执行
    // 设计意图：为标注 @RequirePermissions/@RequireOperation/@Roles 的路由进行访问控制
    //   1. fail-closed：无任何授权元数据且非 @Public 时拒绝请求（P0-04.4，防遗漏声明）
    //   2. 从 request.user.permissions（JwtStrategy 注入）提取用户权限码
    //   3. super_admin 角色 permissions 含 '*'，自动通过所有权限检查
    //   4. 菜单/数据权限使用 OR 逻辑，操作权限使用 AND 逻辑
    // B-02 合并说明：旧 common 守卫（读独立旧 key 的那套）已于 2026-08-14 删除，
    //   全库统一使用本守卫 + permissions 元数据 key
    // 信息时效：截至 2026-08-14
    {
      provide: APP_GUARD,
      useClass: PermissionGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: CircuitBreakerInterceptor,
    },
    // 漏洞4修复：XSS 净化全局拦截器
    // 执行顺序：在 CircuitBreakerInterceptor 之后、AuditLogInterceptor 之前
    // 设计意图：在请求到达 ValidationPipe 之前，对所有字符串入参自动净化
    //   1. 移除 <script>、<iframe>、on* 事件处理器等 XSS 危险载荷
    //   2. SQL 注入模式命中仅告警放行（2026-08-23 P2 去腐蚀）——
    //      根本防线是 TypeORM 参数化查询；严格拒绝场景用 sanitizeStringStrict
    //   3. 普通字符（& < > " '）不再全量 HTML 实体编码，避免腐蚀正常输入
    // 跳过字段：file/buffer/password/content/markdown/html（详见 XssSanitizerInterceptor.SKIP_FIELDS）
    // 信息时效：截至 2026-08-23
    {
      provide: APP_INTERCEPTOR,
      useClass: XssSanitizerInterceptor,
    },
    // 审计日志拦截器：自动记录所有 CUD 请求到 audit_log 表
    // 依赖 AuditLogModule 提供 AuditLogService
    {
      provide: APP_INTERCEPTOR,
      useClass: AuditLogInterceptor,
    },
  ],
})
export class AppModule implements NestModule {
  /**
   * 全局中间件注册：错误兜底中间件
   *
   * 设计意图：
   *   - 在请求最外层捕获未处理异常，补充 GlobalExceptionFilter 的兜底能力
   *   - 中间件先于过滤器执行，可记录更完整的请求上下文（body/query/headers）
   *   - 仅注册一次，避免与全局异常过滤器重复响应
   */
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(ErrorFallbackMiddleware).forRoutes('{*path}');
  }
}
