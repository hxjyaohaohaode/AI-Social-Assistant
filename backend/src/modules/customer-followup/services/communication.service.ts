import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CommunicationRecordEntity } from '../entities/communication-record.entity';
import { CustomerEntity } from '../entities/customer.entity';
import { AddCommunicationDto, TrackConversionDto } from '../customer-followup.dto';

/**
 * 沟通记录与转化追踪子服务
 *
 * 设计意图：
 *   1. 记录每次与客户的沟通（inbound/outbound + AI/人工）
 *   2. 跟踪转化阶段（contacted → interested → converted / churned）
 *   3. 提供转化漏斗统计（总数/已联系/有意向/已转化/已流失）
 *
 * 信息时效：截至 2026-07-15
 */
@Injectable()
export class CommunicationService {
    private readonly logger = new Logger(CommunicationService.name);

    constructor(
        @InjectRepository(CommunicationRecordEntity)
        private readonly commRepo: Repository<CommunicationRecordEntity>,
        @InjectRepository(CustomerEntity)
        private readonly customerRepo: Repository<CustomerEntity>,
    ) { }

    /**
     * 添加沟通记录
     */
    async addCommunicationRecord(
        customerId: string,
        dto: AddCommunicationDto,
        operatorId?: string,
    ): Promise<CommunicationRecordEntity> {
        await this.ensureCustomerExists(customerId);
        const entity = this.commRepo.create({
            customerId,
            taskId: dto.taskId ?? null,
            channel: dto.channel ?? 'private_message',
            content: dto.content,
            direction: dto.direction ?? 'outbound',
            aiGenerated: dto.aiGenerated ?? false,
            operatorId: operatorId ?? null,
        });
        const saved = await this.commRepo.save(entity);
        this.logger.log(
            `沟通记录已添加: 客户${customerId}, 方向${entity.direction}, AI=${entity.aiGenerated}`,
        );
        return saved;
    }

    /**
     * 获取客户沟通历史（按时间倒序）
     */
    async getCommunicationHistory(
        customerId: string,
        page = 1,
        pageSize = 50,
    ): Promise<{ items: CommunicationRecordEntity[]; total: number }> {
        const limit = Math.min(200, Math.max(1, pageSize));
        const skip = (Math.max(1, page) - 1) * limit;
        const [items, total] = await this.commRepo.findAndCount({
            where: { customerId },
            order: { createdAt: 'DESC' },
            skip,
            take: limit,
        });
        return { items, total };
    }

    /**
     * 转化追踪：更新客户阶段并记录
     */
    async trackConversion(
        customerId: string,
        dto: TrackConversionDto,
    ): Promise<CustomerEntity> {
        const customer = await this.getCustomerOrThrow(customerId);
        customer.stage = dto.stage;
        const saved = await this.customerRepo.save(customer);
        this.logger.log(
            `客户转化阶段更新: ${customerId} → ${dto.stage}`,
        );

        // 同步落一条沟通记录（类型为 outbound 备注，便于历史追溯）
        const noteContent = this.buildConversionNote(dto);
        const record = this.commRepo.create({
            customerId,
            channel: 'other',
            content: noteContent,
            direction: 'outbound',
            aiGenerated: false,
            operatorId: null,
        });
        await this.commRepo.save(record);
        return saved;
    }

    /**
     * 获取转化统计
     * 设计意图：返回各阶段客户数与转化率，支撑漏斗分析
     */
    async getStatistics(): Promise<{
        total: number;
        contacted: number;
        interested: number;
        converted: number;
        churned: number;
        conversionRate: number;
    }> {
        const customers = await this.customerRepo.find();
        const total = customers.length;
        const contacted = customers.filter((c) => c.stage === 'contacted').length;
        const interested = customers.filter((c) => c.stage === 'interested').length;
        const converted = customers.filter((c) => c.stage === 'converted').length;
        const churned = customers.filter((c) => c.stage === 'churned').length;
        return {
            total,
            contacted,
            interested,
            converted,
            churned,
            conversionRate: total > 0
                ? Math.round((converted / total) * 1000) / 10
                : 0,
        };
    }

    /**
     * 获取客户最近一次沟通记录（用于详情页快速预览）
     */
    async getLatestCommunication(customerId: string): Promise<CommunicationRecordEntity | null> {
        const record = await this.commRepo.findOne({
            where: { customerId },
            order: { createdAt: 'DESC' },
        });
        return record;
    }

    private async ensureCustomerExists(customerId: string): Promise<void> {
        const exists = await this.customerRepo.exist({ where: { id: customerId } });
        if (!exists) throw new NotFoundException(`客户不存在: ${customerId}`);
    }

    private async getCustomerOrThrow(customerId: string): Promise<CustomerEntity> {
        const customer = await this.customerRepo.findOne({ where: { id: customerId } });
        if (!customer) throw new NotFoundException(`客户不存在: ${customerId}`);
        return customer;
    }

    private buildConversionNote(dto: TrackConversionDto): string {
        const stageLabel: Record<string, string> = {
            contacted: '已联系',
            interested: '有意向',
            converted: '已转化',
            churned: '已流失',
        };
        const parts: string[] = [`转化阶段更新为「${stageLabel[dto.stage] ?? dto.stage}」`];
        if (dto.amount) parts.push(`转化金额：${dto.amount} 元`);
        if (dto.note) parts.push(`备注：${dto.note}`);
        return parts.join('，');
    }
}
