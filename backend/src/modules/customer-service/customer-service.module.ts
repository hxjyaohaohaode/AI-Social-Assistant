import { Module, Logger, OnModuleInit } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { SessionEntity } from './entities/session.entity';
import { MessageEntity } from './entities/message.entity';
import { LeadEntity } from '../lead-engine/lead.entity';
import { CustomerEntity } from '../customer-followup/entities/customer.entity';
import { CustomerServiceController } from './customer-service.controller';
import { CustomerServiceService } from './customer-service.service';
import { MessageAggregationService } from './services/message-aggregation.service';
import { AiReplyAndTakeoverService } from './services/ai-reply-takeover.service';
import { SensitiveWordFilterService } from './services/sensitive-word-filter.service';
import { DouyinIMAdapter, XhsIMAdapter, WechatIMAdapter, IMAdapterFactory } from './im-adapters/im-adapter.factory';
import { AiModule } from '../ai/ai.module';
import { WebhookSignatureGuard } from './guards/webhook-signature.guard';

/**
 * 智能客服模块（多平台消息聚合 + AI 自动回复 + 人工接管切换 + 敏感词过滤）
 *
 * 设计意图：
 *   1. 合并说明（2026-07-18）：原 ai-customer-service 模块已并入本模块，
 *      路由冲突已解决，IM 适配器框架迁入 im-adapters/ 子目录保留备用。
 *   2. 规范化设计：消息独立存表，会话状态机明确
 *   3. 通过 AiModule 引入 LLMRouterService 用于 AI 回复
 *   4. 新增 SensitiveWordFilterService：AI 回复发送前进行敏感词过滤，
 *      命中 3 次以上自动降级为转人工话术，保障内容合规
 *
 * 信息时效：截至 2026-07-18
 */
@Module({
    imports: [
        TypeOrmModule.forFeature([
            SessionEntity,
            MessageEntity,
            // Task 4.2：客服会话闭环身份挂接（线索/客户实体仓库）
            LeadEntity,
            CustomerEntity,
        ]),
        AiModule,
        // ConfigModule 已在 AppModule 全局注册，此处显式导入仅为 SensitiveWordFilterService 的可读性
        ConfigModule,
    ],
    controllers: [CustomerServiceController],
    providers: [
        CustomerServiceService,
        MessageAggregationService,
        AiReplyAndTakeoverService,
        SensitiveWordFilterService,
        // Webhook 签名校验 Guard（P0-07）
        WebhookSignatureGuard,
        // IM 适配器框架：三个平台空实现 + 工厂（迁移自原 ai-customer-service 模块）
        DouyinIMAdapter,
        XhsIMAdapter,
        WechatIMAdapter,
        IMAdapterFactory,
    ],
    exports: [CustomerServiceService, IMAdapterFactory, SensitiveWordFilterService],
})
export class CustomerServiceModule implements OnModuleInit {
    private readonly logger = new Logger(CustomerServiceModule.name);

    /**
     * 启动时校验 CUSTOMER_SERVICE_WEBHOOK_SECRET（fail-closed）
     *
     * 设计意图：
     *   - 生产环境（NODE_ENV=production）：缺失或长度 <32 字节即抛错，启动失败
     *   - 开发环境：缺失仅 WARN，但 Guard 仍要求签名（用占位 secret，标注 TODO）
     *
     * 信息时效：截至 2026-07-30
     */
    onModuleInit(): void {
        const config = new ConfigService();
        const secret = config.get<string>('CUSTOMER_SERVICE_WEBHOOK_SECRET');
        const isProduction = process.env.NODE_ENV === 'production';

        if (isProduction) {
            if (!secret || secret.length < 32) {
                throw new Error(
                    'CUSTOMER_SERVICE_WEBHOOK_SECRET must be set and >=32 bytes in production (fail-closed). ' +
                        'Application refuses to start without a valid webhook signing secret.',
                );
            }
            this.logger.log('CUSTOMER_SERVICE_WEBHOOK_SECRET verified (>=32 bytes, production)');
            return;
        }

        if (!secret || secret.length < 32) {
            this.logger.warn(
                'CUSTOMER_SERVICE_WEBHOOK_SECRET missing or <32 bytes in development. ' +
                    'WebhookSignatureGuard will reject all webhook requests. ' +
                    'TODO: set a valid secret (>=32 bytes) for local testing.',
            );
            return;
        }
        this.logger.log('CUSTOMER_SERVICE_WEBHOOK_SECRET verified (>=32 bytes, development)');
    }
}
