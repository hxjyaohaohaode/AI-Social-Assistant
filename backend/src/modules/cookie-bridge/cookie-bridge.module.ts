import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HttpModule } from '@nestjs/axios';
import { CookieBridgeController } from './cookie-bridge.controller';
import { CookieManagementController } from './cookie-management.controller';
import { HttpClientService } from './services/http-client.service';
import { WebhookSignerService } from './services/webhook-signer.service';
import { WebhookReceiverService } from './services/webhook-receiver.service';
import { FallbackStrategyService } from './services/fallback-strategy.service';
import { SpawnRunnerService } from './services/spawn-runner.service';
import { PythonBridgeFallbackService } from './services/python-bridge-fallback.service';
import { TaskDispatcherService } from './services/task-dispatcher.service';
import { CookieManagementService } from './services/cookie-management.service';
// 2026-08-23：Redis Stream 消费者（Python cookie-auto → NestJS 异步事件通道，闭合 XADD 链路）
import { EventStreamConsumerService } from './services/event-stream-consumer.service';
import { CookieRecordEntity } from './entities/cookie-record.entity';
import { PublishRecordEntity } from './entities/publish-record.entity';
import { CalibrationRecordEntity } from './entities/calibration-record.entity';
import { CookieEventEntity } from './entities/cookie-event.entity';
// 2026-08-23 P2：FallbackStrategyService 能力矩阵从 system_settings 读取覆盖
import { SystemSettingEntity } from '../settings/settings.entity';
import { NotificationModule } from '../notification/notification.module';

/**
 * Cookie 桥接层模块。
 *
 * 设计意图：
 *   - 作为 NestJS 主项目与 Python Cookie 子系统之间的统一桥接层
 *   - 集成 HTTP API + Spawn 子进程双通道（HTTP 主用，Spawn 备用）
 *   - 集成 HMAC Webhook 签名验证（防篡改 + 防重放）
 *   - 集成智能分级降级策略（OAuth 失败 → Cookie 降级）
 *   - 持久化发布记录、校准记录、事件日志
 *
 * 依赖关系：
 *   - HttpModule：HTTP 通道调用 Python FastAPI
 *   - NotificationModule：严重事件告警推送
 *   - LockModule (@Global)：提供 REDIS_CLIENT 用于 Nonce 去重
 *   - ConfigModule (@Global)：读取 COOKIE_AUTO_* 环境变量
 *
 * 导出服务：
 *   - TaskDispatcherService：其他模块（如 publish 模块 OAuth 失败时）可注入此服务触发 Cookie 降级
 *
 * 信息时效: 截至 2026-07-27
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      CookieRecordEntity,
      PublishRecordEntity,
      CalibrationRecordEntity,
      CookieEventEntity,
      SystemSettingEntity,
    ]),
    HttpModule,
    NotificationModule,
  ],
  controllers: [CookieBridgeController, CookieManagementController],
  providers: [
    HttpClientService,
    WebhookSignerService,
    WebhookReceiverService,
    FallbackStrategyService,
    SpawnRunnerService,
    // PYTHON_BRIDGE 层兜底矩阵接入（Task 3.2）：HTTP→spawn 判定 + 双通道健康探活
    PythonBridgeFallbackService,
    TaskDispatcherService,
    // Cookie 管理服务：只读查询 + 状态变更（list/get/delete/logout/metrics）
    CookieManagementService,
    // Redis Stream 消费者：消费 cookie-auto:events:webhook（后台启动，Redis 不可用不阻断进程）
    EventStreamConsumerService,
  ],
  exports: [
    TaskDispatcherService,
    HttpClientService,
    FallbackStrategyService,
    // 导出 SpawnRunnerService 供发布链兜底（PublishFallbackService 的 python_spawn 直发通道）
    SpawnRunnerService,
    // 导出 CookieManagementService 供其他模块（如监控/告警）查询数据
    CookieManagementService,
    // 导出 Stream 消费者供 metrics 模块读取 lag/统计
    EventStreamConsumerService,
  ],
})
export class CookieBridgeModule {}
