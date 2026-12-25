import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Like, FindOptionsWhere, QueryFailedError } from 'typeorm';
import { SessionEntity } from '../entities/session.entity';
import { MessageEntity } from '../entities/message.entity';
import { WebhookMessageDto } from '../customer-service.dto';
import { LeadEntity } from '../../lead-engine/lead.entity';
import { CustomerEntity } from '../../customer-followup/entities/customer.entity';

/**
 * 消息聚合子服务
 *
 * 设计意图：
 *   1. 接收各平台 webhook 消息并入库
 *   2. 自动创建/复用会话，更新会话最后消息预览
 *   3. 提供会话列表 + 消息列表分页查询
 *   4. 支持按用户 ID 聚合多平台消息（跨平台统一视图）
 *
 * 信息时效：截至 2026-07-15
 */
@Injectable()
export class MessageAggregationService {
    private readonly logger = new Logger(MessageAggregationService.name);

    constructor(
        @InjectRepository(SessionEntity)
        private readonly sessionRepo: Repository<SessionEntity>,
        @InjectRepository(MessageEntity)
        private readonly messageRepo: Repository<MessageEntity>,
        // Task 4.2 第 5 跳：客服会话 ↔ 线索/客户身份挂接（仅实体仓库，无服务级循环依赖）
        @InjectRepository(LeadEntity)
        private readonly leadRepo: Repository<LeadEntity>,
        @InjectRepository(CustomerEntity)
        private readonly customerRepo: Repository<CustomerEntity>,
    ) { }

    /**
     * 接收平台 webhook 消息
     * 设计意图：
     *   - 通过 externalMessageId 幂等去重（预检 + 唯一索引兜底，2026-08-23 P2）
     *   - 自动按 platform + sourceUserId 查找或创建会话
     *   - 入站消息会触发会话状态机：若会话为 closed 则重置为 active
     */
    async receiveMessage(
        platform: string,
        dto: WebhookMessageDto,
    ): Promise<{ message: MessageEntity; session: SessionEntity }> {
        // 幂等快速路径：若 externalMessageId 已存在，直接返回已有消息
        if (dto.externalMessageId) {
            const existing = await this.messageRepo.findOne({
                where: { externalMessageId: dto.externalMessageId },
            });
            if (existing) {
                const session = await this.getSessionOrThrow(existing.sessionId);
                return { message: existing, session };
            }
        }

        const session = await this.findOrCreateSession(platform, dto);

        const message = this.messageRepo.create({
            sessionId: session.id,
            platform,
            sourceUserId: dto.sourceUserId,
            sourceUserName: dto.sourceUserName ?? null,
            content: dto.content,
            messageType: dto.messageType ?? 'text',
            direction: 'inbound',
            aiReply: false,
            agentHandled: false,
            handledBy: null,
            externalMessageId: dto.externalMessageId ?? null,
        });

        let saved: MessageEntity;
        try {
            // 幂等兜底路径：并发重推命中 UQ_cs_messages2_external_message_id
            // （23505）时，等价于 INSERT ... ON CONFLICT DO NOTHING → 读取既有行返回
            saved = await this.messageRepo.save(message);
        } catch (err) {
            if (
                dto.externalMessageId &&
                this.isUniqueViolation(err) &&
                (err as QueryFailedError & { constraint?: string }).constraint?.includes(
                    'external_message_id',
                )
            ) {
                const existing = await this.messageRepo.findOne({
                    where: { externalMessageId: dto.externalMessageId },
                });
                if (existing) {
                    this.logger.log(`webhook 重推被唯一索引拦截（幂等返回）: ${dto.externalMessageId}`);
                    return { message: existing, session };
                }
            }
            throw err;
        }

        // 更新会话最后消息信息；未读计数改原子自增（UPDATE ... SET count=count+1，
        // 消除读-改-写竞态导致的丢计数），仅 agent 接管状态不计未读
        session.lastMessageAt = saved.createdAt;
        session.lastMessagePreview = this.truncate(dto.content, 200);
        if (session.status === 'closed') {
            session.status = 'active';
        }
        const shouldCountUnread = session.status !== 'agent';
        const updatedSession = await this.sessionRepo.save(session);
        if (shouldCountUnread) {
            // 原子自增（2026-08-23 P2）：UPDATE ... SET unread_count = unread_count + 1，
            // 消除读-改-写竞态导致的丢计数（并发 webhook 下 save 整对象会互相覆盖）
            await this.sessionRepo.update(session.id, {
                unreadCount: () => 'unread_count + 1',
            } as never);
        }

        this.logger.log(
            `收到 ${platform} 平台消息: 会话${session.id}, 用户${dto.sourceUserId}`,
        );
        return { message: saved, session: updatedSession };
    }

    /**
     * 获取会话消息列表（按时间正序，便于聊天窗口展示）
     */
    async getMessages(
        sessionId: string,
        page = 1,
        pageSize = 50,
    ): Promise<{ items: MessageEntity[]; total: number; hasMore: boolean }> {
        const limit = Math.min(200, Math.max(1, pageSize));
        const skip = (Math.max(1, page) - 1) * limit;
        const [items, total] = await this.messageRepo.findAndCount({
            where: { sessionId },
            order: { createdAt: 'ASC' },
            skip,
            take: limit,
        });
        return { items, total, hasMore: skip + limit < total };
    }

    /**
     * 获取会话列表（按最后消息时间倒序）
     */
    async getSessions(filter: {
        platform?: string;
        status?: string;
        keyword?: string;
        page?: number;
        pageSize?: number;
    }): Promise<{ items: SessionEntity[]; total: number }> {
        const page = Math.max(1, filter.page ?? 1);
        const pageSize = Math.min(100, Math.max(1, filter.pageSize ?? 20));

        const where: FindOptionsWhere<SessionEntity> = {};
        if (filter.platform) where.platform = filter.platform;
        if (filter.status) where.status = filter.status as SessionEntity['status'];

        const qb = this.sessionRepo.createQueryBuilder('session');
        if (filter.platform) qb.andWhere('session.platform = :platform', { platform: filter.platform });
        if (filter.status) qb.andWhere('session.status = :status', { status: filter.status });
        if (filter.keyword) {
            qb.andWhere(
                '(session.sourceUserName LIKE :kw OR session.sourceUserId LIKE :kw)',
                { kw: `%${filter.keyword}%` },
            );
        }
        qb.orderBy('session.lastMessageAt', 'DESC')
            .skip((page - 1) * pageSize)
            .take(pageSize);

        const [items, total] = await qb.getManyAndCount();
        return { items, total };
    }

    /**
     * 聚合指定平台用户的多平台消息
     * 设计意图：通过 sourceUserId 跨平台拉取所有消息（按时间正序合并）
     */
    async aggregateMultiPlatformMessages(
        sourceUserId: string,
        page = 1,
        pageSize = 100,
    ): Promise<{ items: MessageEntity[]; total: number }> {
        const limit = Math.min(200, Math.max(1, pageSize));
        const skip = (Math.max(1, page) - 1) * limit;
        const [items, total] = await this.messageRepo.findAndCount({
            where: { sourceUserId },
            order: { createdAt: 'ASC' },
            skip,
            take: limit,
        });
        return { items, total };
    }

    /**
     * 重置会话未读计数（用户查看会话时调用）
     */
    async resetUnreadCount(sessionId: string): Promise<void> {
        await this.sessionRepo.update(sessionId, { unreadCount: 0 });
    }

    /**
     * 持久化一条出站消息（AI 或人工发送）
     */
    async persistOutboundMessage(params: {
        sessionId: string;
        platform: string;
        sourceUserId: string;
        sourceUserName: string | null;
        content: string;
        messageType?: MessageEntity['messageType'];
        aiReply: boolean;
        agentHandled: boolean;
        handledBy: string | null;
    }): Promise<MessageEntity> {
        const message = this.messageRepo.create({
            sessionId: params.sessionId,
            platform: params.platform,
            sourceUserId: params.sourceUserId,
            sourceUserName: params.sourceUserName,
            content: params.content,
            messageType: params.messageType ?? 'text',
            direction: 'outbound',
            aiReply: params.aiReply,
            agentHandled: params.agentHandled,
            handledBy: params.handledBy,
            externalMessageId: null,
        });
        const saved = await this.messageRepo.save(message);

        // 同步更新会话最后消息预览
        await this.sessionRepo.update(params.sessionId, {
            lastMessageAt: saved.createdAt,
            lastMessagePreview: this.truncate(params.content, 200),
        });

        return saved;
    }

    /**
     * 通过客户 ID 查找关联会话（用于客服→客户跟进联动）
     */
    async findSessionByCustomer(customerId: string): Promise<SessionEntity[]> {
        return this.sessionRepo.find({
            where: { customerId },
            order: { lastMessageAt: 'DESC' },
        });
    }

    /**
     * 模糊查询会话（备用方法）
     */
    async searchSessions(keyword: string): Promise<SessionEntity[]> {
        return this.sessionRepo.find({
            where: { sourceUserName: Like(`%${keyword}%`) },
            take: 20,
            order: { lastMessageAt: 'DESC' },
        });
    }

    async getSession(sessionId: string): Promise<SessionEntity> {
        return this.getSessionOrThrow(sessionId);
    }

    /**
     * 更新会话状态
     */
    async updateSessionStatus(
        sessionId: string,
        status: SessionEntity['status'],
        assignedAgent?: string | null,
    ): Promise<SessionEntity> {
        const session = await this.getSessionOrThrow(sessionId);
        session.status = status;
        if (assignedAgent !== undefined) {
            session.assignedAgent = assignedAgent;
        }
        return this.sessionRepo.save(session);
    }

    private async getSessionOrThrow(sessionId: string): Promise<SessionEntity> {
        const session = await this.sessionRepo.findOne({ where: { id: sessionId } });
        if (!session) throw new NotFoundException(`会话不存在: ${sessionId}`);
        return session;
    }

    /** Postgres 唯一约束冲突（23505 unique_violation）判定 */
    private isUniqueViolation(err: unknown): boolean {
        return (
            err instanceof QueryFailedError &&
            (err as QueryFailedError & { code?: string }).code === '23505'
        );
    }

    /**
     * 查找或创建会话
     * 设计意图：同一平台同一用户只保留一个 active/waiting/agent 状态会话
     */
    private async findOrCreateSession(
        platform: string,
        dto: WebhookMessageDto,
    ): Promise<SessionEntity> {
        const existing = await this.sessionRepo.findOne({
            where: { platform, sourceUserId: dto.sourceUserId },
            order: { lastMessageAt: 'DESC' },
        });
        if (existing && existing.status !== 'closed') {
            // 已有未关闭会话，复用
            if (dto.sourceUserName && existing.sourceUserName !== dto.sourceUserName) {
                existing.sourceUserName = dto.sourceUserName;
            }
            // Task 4.2 第 5 跳：存量会话补挂闭环身份（仅缺失时尝试一次）
            if (!existing.leadId) {
                const identity = await this.resolveLoopIdentity(platform, dto.sourceUserId);
                if (identity) {
                    existing.leadId = identity.leadId;
                    existing.customerId = existing.customerId ?? identity.customerId;
                }
            }
            return this.sessionRepo.save(existing);
        }

        // 创建新会话（Task 4.2 第 5 跳：创建即反查线索池挂接闭环身份）
        const identity = await this.resolveLoopIdentity(platform, dto.sourceUserId);
        const session = this.sessionRepo.create({
            platform,
            sourceUserId: dto.sourceUserId,
            sourceUserName: dto.sourceUserName ?? null,
            customerId: identity?.customerId ?? null,
            leadId: identity?.leadId ?? null,
            status: 'active',
            assignedAgent: null,
            unreadCount: 0,
            lastMessageAt: null,
            lastMessagePreview: null,
        });
        return this.sessionRepo.save(session);
    }

    /**
     * Task 4.2 第 5 跳：按 platform + sourceUserId 反查线索池，解析客服会话的闭环身份
     *
     * 设计意图：
     *   - 与 AutoLeadCaptureService 采集去重同口径（metadata LIKE platformUserId），
     *     保证"采集时写入的用户标识"与"客服消息的用户标识"能对上，杜绝孤儿会话
     *   - 命中线索后按 leadId 查客户跟进模块客户（cf_customers.lead_id），无客户则为 null
     *   - 查询失败仅记日志：会话创建是主流程，身份挂接为尽力而为的增强
     */
    private async resolveLoopIdentity(
        platform: string,
        sourceUserId: string,
    ): Promise<{ leadId: string; customerId: string | null } | null> {
        try {
            const lead = await this.leadRepo
                .createQueryBuilder('lead')
                .where('lead.platform = :platform', { platform })
                .andWhere('lead.metadata LIKE :pattern', { pattern: `%${sourceUserId}%` })
                .orderBy('lead.createdAt', 'DESC')
                .getOne();
            if (!lead) return null;
            const customer = await this.customerRepo.findOne({ where: { leadId: lead.id } });
            return { leadId: lead.id, customerId: customer?.id ?? null };
        } catch (error) {
            this.logger.warn(
                `会话闭环身份解析失败（不影响会话创建）: platform=${platform}, ${(error as Error).message}`,
            );
            return null;
        }
    }

    private truncate(text: string, max: number): string {
        if (text.length <= max) return text;
        return text.slice(0, max - 3) + '...';
    }
}
