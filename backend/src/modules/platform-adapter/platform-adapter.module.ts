import { Module, Global, OnModuleInit } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HttpModule } from '@nestjs/axios';
import { PlatformAdapterFactory } from './services/platform-adapter.factory';
import { PlatformAccountService } from './services/platform-account.service';
import { UnifiedPublishService } from './services/unified-publish.service';
import { PlatformAdapterController } from './platform-adapter.controller';
import { DouyinAdapter } from './adapters/douyin.adapter';
import { XiaohongshuAdapter } from './adapters/xiaohongshu.adapter';
import { OauthStateUtil } from './utils/oauth-state.util';
import { MatrixModule } from '../matrix/matrix.module';
import { SettingsModule } from '../settings/settings.module';
import { ContentModule } from '../content/content.module';
import { AiModule } from '../ai/ai.module';
import { PlatformAccountEntity } from '../matrix/entities/platform-account.entity';
import { PublishRecordEntity } from '../publish/entities/publish-record.entity';
import { AuditLogEntity } from '../../common/entities/audit-log.entity';
import { PlatformAdapter } from './interfaces/platform-adapter.interface';
// 视频号暂未提供新版 Adapter，沿用旧版 Publisher 做占位注册
import { WechatChannelPublisher } from '../matrix/publishers/wechat-channel.publisher';

/**
 * PlatformAdapterModule — 平台适配器模块
 *
 * 设计意图：
 *  1. 统一对接抖音/小红书/视频号等第三方平台的 OAuth + 发布 + 数据回流
 *  2. 复用 MatrixModule 的 DouyinOAuthService / SecurityService（已实现 state 签名/CSRF 防护/token 加密）
 *  3. 复用 SettingsModule 读取平台凭证（client_key/client_secret）
 *  4. 复用 ContentModule 查询待发布内容
 *  5. 复用 AiModule 的 LLMRouterService 做多平台内容适配
 *  6. 全局模块：其他模块可直接注入 UnifiedPublishService
 *
 * 注意：旧版 Publisher（DouyinPublisher/XiaohongshuPublisher）仍在 MatrixModule 中注册并被
 *      publish 模块的 PublishService（走 BullMQ 队列）使用，本模块不再重复注册，避免覆盖新版 Adapter。
 */
@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([PlatformAccountEntity, PublishRecordEntity, AuditLogEntity]),
    HttpModule,
    MatrixModule,
    SettingsModule,
    ContentModule,
    AiModule,
  ],
  controllers: [PlatformAdapterController],
  providers: [
    PlatformAdapterFactory,
    PlatformAccountService,
    UnifiedPublishService,
    // P0-08: OAuth state HMAC 签名工具(小红书/抖音统一使用)
    OauthStateUtil,
    // 新版 Adapter（真实 OAuth + 平台 API）
    DouyinAdapter,
    XiaohongshuAdapter,
    // 视频号旧版 Publisher（仅用于占位注册，提供 publish/validateContent/getPreview）
    WechatChannelPublisher,
  ],
  exports: [
    PlatformAdapterFactory,
    PlatformAccountService,
    UnifiedPublishService,
    DouyinAdapter,
    XiaohongshuAdapter,
    OauthStateUtil,
  ],
})
export class PlatformAdapterModule implements OnModuleInit {
  constructor(
    private readonly factory: PlatformAdapterFactory,
    private readonly douyinAdapter: DouyinAdapter,
    private readonly xiaohongshuAdapter: XiaohongshuAdapter,
    private readonly wechatChannelPublisher: WechatChannelPublisher,
  ) { }

  onModuleInit(): void {
    // 注册新版 Adapter（抖音/小红书：真实 OAuth + 平台 API）
    this.factory.register(this.douyinAdapter);
    this.factory.register(this.xiaohongshuAdapter);

    // 视频号：暂未实现真实 OAuth，保留旧版 Publisher 占位（仅 publish/validate/getPreview 可用）
    // 旧版 Publisher 签名为 Record<string, unknown>，需通过适配层包装为新版 PlatformAdapter
    const wechatAdapter: PlatformAdapter = {
      platform: 'wechat_channel',
      generateAuthUrl: async () => '',
      handleCallback: async () => {
        throw new Error('视频号 OAuth 暂未实现');
      },
      refreshAccessToken: async () => {
        throw new Error('视频号 token 刷新暂未实现');
      },
      publish: async (content, account) =>
        this.wechatChannelPublisher.publish(
          content as unknown as Record<string, unknown>,
          account as unknown as Record<string, unknown>,
        ) as Promise<{ platform: string; postId: string; status: 'published' | 'under_review' | 'failed' | 'queued_for_rpa'; postUrl?: string; message?: string }>,
      validateContent: async (content) =>
        this.wechatChannelPublisher.validateContent(content as unknown as Record<string, unknown>),
      getPreview: async (content, account) =>
        this.wechatChannelPublisher.getPreview(
          content as unknown as Record<string, unknown>,
          account as unknown as Record<string, unknown> | undefined,
        ),
      getCapabilities: () => ({
        canPublish: false,
        canPublishViaApi: false,
        canCollectData: false,
        canCollectCompetitorData: false,
        canManageComments: false,
        canAutoReply: false,
        maxTitleLength: 30,
        maxBodyLength: 0,
        supportedFormats: ['mp4', 'mov', 'm4v'],
        requiresOAuth: false,
        requiresEnterpriseVerification: true,
      }),
    };
    this.factory.register(wechatAdapter);
  }
}
