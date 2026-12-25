import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between } from 'typeorm';
import { ConversionEventEntity } from '../entities/conversion-event.entity';
import { CreateConversionEventDto, QueryConversionEventsDto } from '../dto/conversion-tracking.dto';
import { CustomerEntity } from '../../customer-followup/entities/customer.entity';
import { LeadEntity } from '../../lead-engine/lead.entity';
import { LeadScoringService } from '../../lead-engine/services/lead-scoring.service';

/**
 * 转化追踪核心服务
 *
 * 设计意图：
 *   1. recordEvent：记录转化事件（下单/付款/复购/退款/流失），同步更新客户阶段
 *   2. getEvents：分页查询转化事件，支持按客户/线索/类型/时间筛选
 *   3. calculateLTV：客户生命周期价值 = 订单总额 + 付款总额 - 退款总额
 *   4. getFunnelAnalysis：转化漏斗（线索 → 跟进 → 成交 → 复购）
 *   5. getConversionRate：转化率统计
 *
 * 信息时效：截至 2026-07-18
 */
@Injectable()
export class ConversionTrackingService {
    private readonly logger = new Logger(ConversionTrackingService.name);

    constructor(
        @InjectRepository(ConversionEventEntity)
        private readonly eventRepo: Repository<ConversionEventEntity>,
        // Task 4.2 第 7 跳：转化回写客户阶段/线索状态 + 内容归因透传（仅实体仓库）
        @InjectRepository(CustomerEntity)
        private readonly customerRepo: Repository<CustomerEntity>,
        @InjectRepository(LeadEntity)
        private readonly leadRepo: Repository<LeadEntity>,
        // Task 4.2 第 8 跳：转化结果回流评分模型
        private readonly scoringService: LeadScoringService,
    ) { }

    /**
     * 记录转化事件
     * 设计意图：
     *   - occurredAt 缺省取当前时间，支持历史事件回补
     *   - 退款事件允许 amount 为负数（业务层不做强制，DTO 层已 Min(0)）
     *   - Task 4.2 第 7 跳：contentId 内容归因——DTO 未显式携带时从线索 contentId 透传；
     *     事件落库后回写客户阶段与线索状态（详见 syncLoopStatusAfterEvent）
     *   - Task 4.2 第 8 跳：转化结果回流评分模型（热度调整 + 训练样本，失败不阻塞事件主流程）
     */
    async recordEvent(
        dto: CreateConversionEventDto,
        operatorId?: string,
    ): Promise<ConversionEventEntity> {
        const lead = dto.leadId
            ? await this.leadRepo.findOne({ where: { id: dto.leadId } })
            : null;
        const contentId = dto.contentId ?? lead?.contentId ?? null;

        const entity = this.eventRepo.create({
            customerId: dto.customerId,
            leadId: dto.leadId ?? null,
            taskId: dto.taskId ?? null,
            contentId,
            eventType: dto.eventType,
            source: dto.source ?? 'other',
            amount: dto.amount ?? 0,
            currency: dto.currency ?? 'CNY',
            productSku: dto.productSku ?? null,
            orderNo: dto.orderNo ?? null,
            note: dto.note ?? null,
            occurredAt: dto.occurredAt ? new Date(dto.occurredAt) : new Date(),
            operatorId: operatorId ?? null,
        });
        const saved = await this.eventRepo.save(entity);
        this.logger.log(
            `转化事件已记录: id=${saved.id}, type=${dto.eventType}, customer=${dto.customerId}, amount=${entity.amount}`,
        );

        // Task 4.2 第 7 跳：转化回写客户阶段与线索状态（闭环状态机推进）
        await this.syncLoopStatusAfterEvent(dto, saved);

        // Task 4.2 第 8 跳：转化回流评分模型（尽力而为，失败仅记日志不影响事件主流程）
        if (dto.leadId) {
            try {
                await this.scoringService.applyConversionFeedback({
                    leadId: dto.leadId,
                    eventType: dto.eventType,
                    amount: dto.amount ?? 0,
                    occurredAt: saved.occurredAt,
                });
            } catch (error) {
                this.logger.error(
                    `转化回流评分失败: lead=${dto.leadId}, ${(error as Error).message}`,
                );
            }
        }
        return saved;
    }

    /**
     * Task 4.2 第 7 跳：转化事件回写客户阶段与线索状态
     *
     * 状态映射：
     *   - 正向事件（order/payment/repurchase）：customer.stage → converted；lead.status → converted
     *   - churn：customer.stage → churned（线索不动，流失以客户口径记录）
     *   - refund：不改变阶段（财务行为，非生命周期跃迁）
     * 仅前移不回退：已处于终态（converted/churned）的对象不覆盖。
     * 回写失败仅记日志：事件落库是主流程，状态同步为副作用。
     */
    private async syncLoopStatusAfterEvent(
        dto: CreateConversionEventDto,
        event: ConversionEventEntity,
    ): Promise<void> {
        const positive =
            event.eventType === 'order' ||
            event.eventType === 'payment' ||
            event.eventType === 'repurchase';
        try {
            const customer = await this.customerRepo.findOne({
                where: { id: dto.customerId },
            });
            if (customer) {
                if (positive && customer.stage !== 'converted') {
                    customer.stage = 'converted';
                    await this.customerRepo.save(customer);
                } else if (event.eventType === 'churn' && customer.stage !== 'churned') {
                    customer.stage = 'churned';
                    await this.customerRepo.save(customer);
                }
            }
            if (positive && dto.leadId) {
                const lead = await this.leadRepo.findOne({ where: { id: dto.leadId } });
                if (lead && lead.status !== 'converted') {
                    lead.status = 'converted';
                    await this.leadRepo.save(lead);
                }
            }
        } catch (error) {
            this.logger.error(
                `转化状态回写失败: event=${event.id}, ${(error as Error).message}`,
            );
        }
    }

    /**
     * 分页查询转化事件
     */
    async getEvents(query: QueryConversionEventsDto): Promise<{
        items: ConversionEventEntity[];
        total: number;
    }> {
        const page = Math.max(1, query.page ?? 1);
        const pageSize = Math.min(200, Math.max(1, query.pageSize ?? 50));

        const qb = this.eventRepo.createQueryBuilder('e');
        if (query.customerId) qb.andWhere('e.customerId = :customerId', { customerId: query.customerId });
        if (query.leadId) qb.andWhere('e.leadId = :leadId', { leadId: query.leadId });
        if (query.eventType) qb.andWhere('e.eventType = :eventType', { eventType: query.eventType });
        if (query.startDate) qb.andWhere('e.occurredAt >= :startDate', { startDate: new Date(query.startDate) });
        if (query.endDate) qb.andWhere('e.occurredAt <= :endDate', { endDate: new Date(query.endDate) });

        qb.orderBy('e.occurredAt', 'DESC')
            .skip((page - 1) * pageSize)
            .take(pageSize);

        const [items, total] = await qb.getManyAndCount();
        return { items, total };
    }

    /**
     * 计算客户生命周期价值（LTV）
     *
     * 公式：LTV = 订单总额 + 付款总额 - 退款总额
     * 设计意图：
     *   - 订单(order)与付款(payment)分开统计，避免重复计算
     *   - 退款(refund)按正数录入，从 LTV 中扣除
     *   - 流失(churn)事件不影响 LTV 数值，仅作为客户状态标记
     */
    async calculateLTV(customerId: string): Promise<{
        customerId: string;
        ltv: number;
        totalOrderAmount: number;
        totalPaymentAmount: number;
        totalRefundAmount: number;
        orderCount: number;
        repurchaseCount: number;
    }> {
        const events = await this.eventRepo.find({
            where: { customerId },
        });
        const totalOrderAmount = this.sumAmount(events, 'order');
        const totalPaymentAmount = this.sumAmount(events, 'payment');
        const totalRefundAmount = this.sumAmount(events, 'refund');
        const orderCount = events.filter((e) => e.eventType === 'order').length;
        const repurchaseCount = events.filter((e) => e.eventType === 'repurchase').length;
        const ltv = Math.round((totalOrderAmount + totalPaymentAmount - totalRefundAmount) * 100) / 100;

        return {
            customerId,
            ltv,
            totalOrderAmount,
            totalPaymentAmount,
            totalRefundAmount,
            orderCount,
            repurchaseCount,
        };
    }

    /**
     * 转化漏斗分析
     *
     * 漏斗：线索数 → 已跟进 → 已下单 → 已复购
     * 设计意图：
     *   - 基于 leadId 字段反查线索池，统计线索总数
     *   - 跟进数 = 有跟进任务关联的事件数
     *   - 成交数 = order 事件去重客户数
     *   - 复购数 = repurchase 事件去重客户数
     */
    async getFunnelAnalysis(startDate?: string, endDate?: string): Promise<{
        totalLeads: number;
        followedUp: number;
        ordered: number;
        repurchased: number;
        leadToOrderRate: number;
        orderToRepurchaseRate: number;
    }> {
        const range = this.resolveRange(startDate, endDate);
        const qb = this.eventRepo
            .createQueryBuilder('e')
            .where('e.occurredAt >= :start', { start: range.start })
            .andWhere('e.occurredAt <= :end', { end: range.end });

        const events = await qb.getMany();
        const uniqueLeads = new Set(events.map((e) => e.leadId).filter((v): v is string => !!v));
        const uniqueOrderedCustomers = new Set(
            events.filter((e) => e.eventType === 'order').map((e) => e.customerId),
        );
        const uniqueRepurchaseCustomers = new Set(
            events.filter((e) => e.eventType === 'repurchase').map((e) => e.customerId),
        );
        const followedUp = events.filter((e) => e.taskId !== null).length;

        const totalLeads = uniqueLeads.size;
        const ordered = uniqueOrderedCustomers.size;
        const repurchased = uniqueRepurchaseCustomers.size;

        return {
            totalLeads,
            followedUp,
            ordered,
            repurchased,
            leadToOrderRate: totalLeads > 0
                ? Math.round((ordered / totalLeads) * 1000) / 10
                : 0,
            orderToRepurchaseRate: ordered > 0
                ? Math.round((repurchased / ordered) * 1000) / 10
                : 0,
        };
    }

    /**
     * 转化率统计
     * 设计意图：按事件类型聚合，返回各类型事件数与占比
     */
    async getConversionRate(startDate?: string, endDate?: string): Promise<{
        total: number;
        byType: Array<{ eventType: string; count: number; ratio: number }>;
    }> {
        const range = this.resolveRange(startDate, endDate);
        const events = await this.eventRepo.find({
            where: {
                occurredAt: Between(range.start, range.end),
            },
        });
        const total = events.length;
        const typeCounts = new Map<string, number>();
        for (const e of events) {
            typeCounts.set(e.eventType, (typeCounts.get(e.eventType) ?? 0) + 1);
        }
        const byType = Array.from(typeCounts.entries())
            .map(([eventType, count]) => ({
                eventType,
                count,
                ratio: total > 0 ? Math.round((count / total) * 1000) / 10 : 0,
            }))
            .sort((a, b) => b.count - a.count);
        return { total, byType };
    }

    /**
     * 批量记录转化事件（用于导入场景）
     */
    async batchRecordEvents(
        dtos: CreateConversionEventDto[],
        operatorId?: string,
    ): Promise<{ recorded: number; failed: number }> {
        let recorded = 0;
        let failed = 0;
        for (const dto of dtos) {
            try {
                await this.recordEvent(dto, operatorId);
                recorded++;
            } catch (error) {
                this.logger.error(`批量记录转化事件失败: ${(error as Error).message}`);
                failed++;
            }
        }
        return { recorded, failed };
    }

    private sumAmount(
        events: ConversionEventEntity[],
        type: ConversionEventEntity['eventType'],
    ): number {
        return events
            .filter((e) => e.eventType === type)
            .reduce((sum, e) => sum + Number(e.amount), 0);
    }

    private resolveRange(startDate?: string, endDate?: string): { start: Date; end: Date } {
        const end = endDate ? new Date(endDate) : new Date();
        const start = startDate
            ? new Date(startDate)
            : new Date(end.getTime() - 30 * 24 * 60 * 60 * 1000);
        return { start, end };
    }

    /** 暴露给复购分析服务使用的查询入口 */
    async findEventsByCustomer(customerId: string): Promise<ConversionEventEntity[]> {
        return this.eventRepo.find({
            where: { customerId },
            order: { occurredAt: 'ASC' },
        });
    }
}
