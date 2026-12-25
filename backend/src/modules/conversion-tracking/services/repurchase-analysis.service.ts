import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConversionEventEntity } from '../entities/conversion-event.entity';
import { ConversionTrackingService } from './conversion-tracking.service';

/**
 * 复购分析服务
 *
 * 设计意图：
 *   1. identifyRepurchaseCustomers：识别高价值复购客户（复购次数 ≥ 2 且无 churn 事件）
 *   2. getRepurchaseReminders：复购提醒（已下单但未在周期内复购的客户）
 *   3. analyzeRepurchaseCycle：复购周期分析（平均/中位数/分布）
 *
 * 业务逻辑：
 *   - 复购客户定义：有 ≥ 2 次 order 或 repurchase 事件的客户
 *   - 复购周期：相邻两次下单事件的时间间隔
 *   - 高价值客户：LTV 排名 Top 20% 或复购次数排名 Top 20%
 *
 * 信息时效：截至 2026-07-18
 */
@Injectable()
export class RepurchaseAnalysisService {
    private readonly logger = new Logger(RepurchaseAnalysisService.name);

    constructor(
        @InjectRepository(ConversionEventEntity)
        private readonly eventRepo: Repository<ConversionEventEntity>,
        private readonly trackingService: ConversionTrackingService,
    ) { }

    /**
     * 识别高价值复购客户
     *
     * 策略：
     *   1. 查询所有有复购事件（order/repurchase）的客户
     *   2. 过滤掉有 churn 事件的客户
     *   3. 按 LTV 降序排序，取 Top N（默认 100）
     *   4. 返回客户 ID、复购次数、LTV、最近一次下单时间
     */
    async identifyRepurchaseCustomers(limit = 100): Promise<Array<{
        customerId: string;
        repurchaseCount: number;
        orderCount: number;
        ltv: number;
        lastOrderAt: Date | null;
        isHighValue: boolean;
    }>> {
        const events = await this.eventRepo.find({
            where: [
                { eventType: 'order' },
                { eventType: 'repurchase' },
            ],
            order: { occurredAt: 'DESC' },
        });

        const customerMap = new Map<string, ConversionEventEntity[]>();
        for (const e of events) {
            if (!customerMap.has(e.customerId)) {
                customerMap.set(e.customerId, []);
            }
            customerMap.get(e.customerId)!.push(e);
        }

        // 过滤掉有 churn 事件的客户
        const churnedCustomers = await this.getChurnedCustomerIds();
        const candidates: Array<{
            customerId: string;
            repurchaseCount: number;
            orderCount: number;
            ltv: number;
            lastOrderAt: Date | null;
        }> = [];

        for (const [customerId, customerEvents] of customerMap) {
            if (churnedCustomers.has(customerId)) continue;
            const repurchaseCount = customerEvents.filter((e) => e.eventType === 'repurchase').length;
            const orderCount = customerEvents.filter((e) => e.eventType === 'order').length;
            // 至少 2 次 order 或有 repurchase 事件才算复购客户
            if (orderCount < 2 && repurchaseCount === 0) continue;

            const ltvResult = await this.trackingService.calculateLTV(customerId);
            const lastOrderAt = customerEvents
                .filter((e) => e.eventType === 'order' || e.eventType === 'repurchase')
                .map((e) => e.occurredAt)
                .sort((a, b) => b.getTime() - a.getTime())[0] ?? null;

            candidates.push({
                customerId,
                repurchaseCount,
                orderCount,
                ltv: ltvResult.ltv,
                lastOrderAt,
            });
        }

        // 按 LTV 降序排序
        candidates.sort((a, b) => b.ltv - a.ltv);
        const top = candidates.slice(0, limit);
        // 高价值客户定义：LTV 排名 Top 20% 或复购次数 ≥ 3
        const highValueThreshold = Math.max(1, Math.floor(top.length * 0.2));
        return top.map((c, idx) => ({
            ...c,
            isHighValue: idx < highValueThreshold || c.repurchaseCount >= 3,
        }));
    }

    /**
     * 复购提醒：识别应复购但未复购的客户
     *
     * 策略：
     *   1. 查询所有有 order 事件的客户
     *   2. 排除有 churn 事件的客户
     *   3. 排除最近 cycleDays 内已复购的客户
     *   4. 返回最近一次下单时间距今 ≥ cycleDays 的客户
     *
     * @param cycleDays 复购周期阈值（天），默认 30
     */
    async getRepurchaseReminders(cycleDays = 30): Promise<Array<{
        customerId: string;
        lastOrderAt: Date;
        daysSinceLastOrder: number;
        expectedRepurchaseAt: Date;
        ltv: number;
    }>> {
        const churnedCustomers = await this.getChurnedCustomerIds();
        const orderEvents = await this.eventRepo.find({
            where: { eventType: 'order' },
            order: { occurredAt: 'DESC' },
        });

        // 按客户分组，取最近一次 order 时间
        const lastOrderMap = new Map<string, Date>();
        for (const e of orderEvents) {
            const existing = lastOrderMap.get(e.customerId);
            if (!existing || e.occurredAt > existing) {
                lastOrderMap.set(e.customerId, e.occurredAt);
            }
        }

        const now = new Date();
        const cycleMs = cycleDays * 24 * 60 * 60 * 1000;
        const reminders: Array<{
            customerId: string;
            lastOrderAt: Date;
            daysSinceLastOrder: number;
            expectedRepurchaseAt: Date;
            ltv: number;
        }> = [];

        for (const [customerId, lastOrderAt] of lastOrderMap) {
            if (churnedCustomers.has(customerId)) continue;
            const elapsed = now.getTime() - lastOrderAt.getTime();
            if (elapsed < cycleMs) continue;

            // 检查是否在周期内已有 repurchase 事件
            const recentRepurchase = await this.eventRepo.findOne({
                where: {
                    customerId,
                    eventType: 'repurchase',
                },
                order: { occurredAt: 'DESC' },
            });
            if (recentRepurchase && recentRepurchase.occurredAt > lastOrderAt) {
                // 已有更新的复购事件，跳过
                continue;
            }

            const ltvResult = await this.trackingService.calculateLTV(customerId);
            const daysSinceLastOrder = Math.floor(elapsed / (24 * 60 * 60 * 1000));
            const expectedRepurchaseAt = new Date(lastOrderAt.getTime() + cycleMs);

            reminders.push({
                customerId,
                lastOrderAt,
                daysSinceLastOrder,
                expectedRepurchaseAt,
                ltv: ltvResult.ltv,
            });
        }

        // 按逾期天数降序排序（逾期越久越紧急）
        return reminders.sort((a, b) => b.daysSinceLastOrder - a.daysSinceLastOrder);
    }

    /**
     * 复购周期分析
     *
     * 设计意图：
     *   - 统计所有客户相邻两次下单事件的平均间隔
     *   - 返回平均周期、中位数周期、最大/最小周期
     *   - 用于复购提醒周期阈值的智能推荐
     */
    async analyzeRepurchaseCycle(): Promise<{
        averageCycleDays: number;
        medianCycleDays: number;
        minCycleDays: number;
        maxCycleDays: number;
        sampleSize: number;
    }> {
        const orderEvents = await this.eventRepo.find({
            where: { eventType: 'order' },
            order: { occurredAt: 'ASC' },
        });

        // 按客户分组
        const customerMap = new Map<string, Date[]>();
        for (const e of orderEvents) {
            if (!customerMap.has(e.customerId)) {
                customerMap.set(e.customerId, []);
            }
            customerMap.get(e.customerId)!.push(e.occurredAt);
        }

        const cycles: number[] = [];
        for (const dates of customerMap.values()) {
            if (dates.length < 2) continue;
            // 按时间正序排序
            dates.sort((a, b) => a.getTime() - b.getTime());
            for (let i = 1; i < dates.length; i++) {
                const diff = dates[i].getTime() - dates[i - 1].getTime();
                cycles.push(diff / (24 * 60 * 60 * 1000));
            }
        }

        if (cycles.length === 0) {
            return {
                averageCycleDays: 0,
                medianCycleDays: 0,
                minCycleDays: 0,
                maxCycleDays: 0,
                sampleSize: 0,
            };
        }

        cycles.sort((a, b) => a - b);
        const sum = cycles.reduce((s, c) => s + c, 0);
        const average = sum / cycles.length;
        const median = cycles.length % 2 === 0
            ? (cycles[cycles.length / 2 - 1] + cycles[cycles.length / 2]) / 2
            : cycles[Math.floor(cycles.length / 2)];

        return {
            averageCycleDays: Math.round(average * 10) / 10,
            medianCycleDays: Math.round(median * 10) / 10,
            minCycleDays: Math.round(cycles[0] * 10) / 10,
            maxCycleDays: Math.round(cycles[cycles.length - 1] * 10) / 10,
            sampleSize: cycles.length,
        };
    }

    private async getChurnedCustomerIds(): Promise<Set<string>> {
        const churnEvents = await this.eventRepo.find({
            where: { eventType: 'churn' },
            select: ['customerId'],
        });
        return new Set(churnEvents.map((e) => e.customerId));
    }
}
