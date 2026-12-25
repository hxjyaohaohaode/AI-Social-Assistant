import { Injectable } from '@nestjs/common';
import { MessageAggregationService } from './services/message-aggregation.service';
import { AiReplyAndTakeoverService } from './services/ai-reply-takeover.service';
import { SessionEntity } from './entities/session.entity';
import { MessageEntity } from './entities/message.entity';
import { WebhookMessageDto, SendMessageDto } from './customer-service.dto';

/**
 * 智能客服主服务（编排层）
 *
 * 设计意图：
 *   作为模块对外暴露的统一入口，聚合两个子服务能力：
 *   - MessageAggregationService：多平台消息聚合 + 会话/消息查询
 *   - AiReplyAndTakeoverService：AI 回复 + 人工接管切换
 *
 *   主 Service 仅做编排，业务逻辑下沉到子服务。
 *
 * 信息时效：截至 2026-07-15
 */
@Injectable()
export class CustomerServiceService {
    constructor(
        private readonly aggregation: MessageAggregationService,
        private readonly aiReplyTakeover: AiReplyAndTakeoverService,
    ) { }

    // ===== 多平台消息聚合 =====
    /**
     * 接收平台 webhook 推送的消息
     *
     * 安全说明（P0-07）：
     *   调用方（CustomerServiceController.webhook）已通过 WebhookSignatureGuard
     *   完成签名校验（HMAC-SHA256 + 时间窗口 + Redis 一次性消耗），
     *   此处直接信任请求来源合法性，不再有"无验证"分支。
     */
    receiveMessage(platform: string, dto: WebhookMessageDto) {
        return this.aggregation.receiveMessage(platform, dto);
    }

    getSessions(filter: Parameters<MessageAggregationService['getSessions']>[0]) {
        return this.aggregation.getSessions(filter);
    }

    getMessages(sessionId: string, page?: number, pageSize?: number) {
        return this.aggregation.getMessages(sessionId, page, pageSize);
    }

    aggregateMultiPlatformMessages(sourceUserId: string, page?: number, pageSize?: number) {
        return this.aggregation.aggregateMultiPlatformMessages(sourceUserId, page, pageSize);
    }

    resetUnreadCount(sessionId: string) {
        return this.aggregation.resetUnreadCount(sessionId);
    }

    getSession(sessionId: string): Promise<SessionEntity> {
        return this.aggregation.getSession(sessionId);
    }

    /**
     * 客服发送消息（人工发送，标记 agentHandled=true）
     */
    async sendMessage(
        sessionId: string,
        dto: SendMessageDto,
        agentId?: string,
    ): Promise<MessageEntity> {
        const session = await this.aggregation.getSession(sessionId);
        // 若会话处于 AI 处理中状态，自动切换为人工接管
        if (session.status === 'active' && dto.agentHandled !== false) {
            await this.aiReplyTakeover.takeoverByAgent(sessionId, agentId ?? 'unknown');
        }
        return this.aggregation.persistOutboundMessage({
            sessionId,
            platform: session.platform,
            sourceUserId: session.sourceUserId,
            sourceUserName: session.sourceUserName,
            content: dto.content,
            messageType: dto.messageType ?? 'text',
            aiReply: false,
            agentHandled: dto.agentHandled ?? true,
            handledBy: agentId ?? null,
        });
    }

    // ===== AI 自动回复 + 人工接管切换 =====
    generateAiReply(sessionId: string) {
        return this.aiReplyTakeover.generateAiReply(sessionId);
    }

    sendAiReply(sessionId: string, reply?: string) {
        return this.aiReplyTakeover.sendAiReply(sessionId, reply);
    }

    takeoverByAgent(sessionId: string, agentId: string) {
        return this.aiReplyTakeover.takeoverByAgent(sessionId, agentId);
    }

    releaseToAi(sessionId: string) {
        return this.aiReplyTakeover.releaseToAi(sessionId);
    }

    getSessionStatus(sessionId: string) {
        return this.aiReplyTakeover.getSessionStatus(sessionId);
    }

    closeSession(sessionId: string) {
        return this.aiReplyTakeover.closeSession(sessionId);
    }
}
