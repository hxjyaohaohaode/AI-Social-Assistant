import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HttpModule } from '@nestjs/axios';
import { MatrixController } from './matrix.controller';
import { MatrixService } from './matrix.service';
import { PlatformAccountEntity } from './entities/platform-account.entity';
import { AccountGroupEntity } from './entities/account-group.entity';
import { OperationLogEntity } from './entities/operation-log.entity';
import { DouyinPublisher } from './publishers/douyin.publisher';
import { XiaohongshuPublisher } from './publishers/xiaohongshu.publisher';
import { WechatChannelPublisher } from './publishers/wechat-channel.publisher';
import { PublisherFactory } from './publishers/publisher.factory';
import { XhsMcpClientService } from './services/xhs-mcp-client.service';
import { ProxyManagerService } from './services/proxy-manager.service';
import { SecurityService } from './services/security.service';
import { DouyinOAuthService } from './services/douyin-oauth.service';
import { AccountSyncService } from './services/account-sync.service';
import { AccountCoordinationService } from './services/account-coordination.service';
// Task 18.2/18.3: 新增健康监控与智能分配服务
import { AccountHealthService } from './services/account-health.service';
import { AccountAssignmentService } from './services/account-assignment.service';
// 拆分后的子 Service：仅在模块内部使用，由 MatrixService 注入并委托调用
import { MatrixAccountService } from './services/matrix-account.service';
import { MatrixGroupService } from './services/matrix-group.service';
import { MatrixHealthService } from './services/matrix-health.service';
import { MatrixOAuthService } from './services/matrix-oauth.service';
import { MatrixBatchService } from './services/matrix-batch.service';
import { MatrixOperationLogService } from './services/matrix-operation-log.service';
// Task 3.4：ACCOUNT_MATRIX 层兜底链服务（账号改派/代理切换/冷却挂起）
import { AccountMatrixFallbackService } from './services/account-matrix-fallback.service';
import { FallbackEventEntity } from '../../common/fallback/fallback-event.entity';
import { SettingsModule } from '../settings/settings.module';
import { NotificationModule } from '../notification/notification.module';
import { AiModule } from '../ai/ai.module';

/**
 * MatrixModule — 矩阵号管理核心模块。
 *
 * 循环依赖说明（截至 2026-07-18）：
 * - 循环链路：MatrixModule → AiModule → ApiKeysModule → MatrixModule
 * - 根因：ApiKeysService 依赖本模块的 SecurityService 做密钥加解密
 * - 修复：本模块对 AiModule 的导入使用 forwardRef()，与 ApiKeysModule 端的 forwardRef 配对
 *   打破编译期循环依赖
 * - 后续优化：将 SecurityService 抽离为独立 SecurityModule
 */
@Module({
  imports: [
    // 修复1：注册 OperationLogEntity，提供真实操作日志存储
    TypeOrmModule.forFeature([PlatformAccountEntity, AccountGroupEntity, OperationLogEntity, FallbackEventEntity]),
    HttpModule,
    SettingsModule,
    // 修复4：Cookie 定时失效检测需通过 NotificationService 推送告警
    NotificationModule,
    // Task 18.3：AccountAssignmentService 依赖 LLMRouterService（由 AiModule 导出）
    // forwardRef：配合 ApiKeysModule 端的 forwardRef 打破三角循环依赖
    forwardRef(() => AiModule),
  ],
  controllers: [MatrixController],
  providers: [
    MatrixService,
    DouyinPublisher,
    XiaohongshuPublisher,
    WechatChannelPublisher,
    PublisherFactory,
    XhsMcpClientService,
    ProxyManagerService,
    SecurityService,
    DouyinOAuthService,
    AccountSyncService,
    AccountCoordinationService,
    // Task 18.2/18.3 新增
    AccountHealthService,
    AccountAssignmentService,
    // 拆分后的子 Service：仅在模块内部使用，由 MatrixService 注入并委托调用
    MatrixAccountService,
    MatrixGroupService,
    MatrixHealthService,
    MatrixOAuthService,
    MatrixBatchService,
    MatrixOperationLogService,
    // Task 3.4：ACCOUNT_MATRIX 层兜底链（发布流程账号选择矩阵）
    AccountMatrixFallbackService,
  ],
  exports: [
    MatrixService,
    DouyinPublisher,
    XiaohongshuPublisher,
    WechatChannelPublisher,
    PublisherFactory,
    SecurityService,
    DouyinOAuthService,
    AccountSyncService,
    AccountCoordinationService,
    AccountHealthService,
    AccountAssignmentService,
    AccountMatrixFallbackService,
  ],
})
export class MatrixModule { }
