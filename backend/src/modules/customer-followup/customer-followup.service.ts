import { Injectable } from '@nestjs/common';
import { FollowupTaskManagerService } from './services/followup-task-manager.service';
import { CommunicationService } from './services/communication.service';
import { ScriptGenerationService } from './services/script-generation.service';
import {
    CreateFollowupTaskDto,
    UpdateFollowupTaskDto,
    GenerateScriptDto,
    CreateCustomerDto,
    AddCommunicationDto,
    TrackConversionDto,
} from './customer-followup.dto';
import { FollowupTaskEntity } from './entities/followup-task.entity';
import { CustomerEntity } from './entities/customer.entity';
import { CommunicationRecordEntity } from './entities/communication-record.entity';

/**
 * 客户跟进主服务（编排层）
 *
 * 设计意图：
 *   作为模块对外暴露的统一入口，将三个子服务的能力聚合：
 *   - FollowupTaskManagerService：任务 CRUD + 状态流转
 *   - CommunicationService：沟通记录 + 转化追踪
 *   - ScriptGenerationService：AI 话术生成
 *
 *   主 Service 仅做编排，不包含业务逻辑，确保单一职责。
 *
 * 信息时效：截至 2026-07-15
 */
@Injectable()
export class CustomerFollowupService {
    constructor(
        private readonly taskManager: FollowupTaskManagerService,
        private readonly communication: CommunicationService,
        private readonly scriptGen: ScriptGenerationService,
    ) { }

    // ===== 任务管理 =====
    createTask(dto: CreateFollowupTaskDto, creatorId?: string): Promise<FollowupTaskEntity> {
        return this.taskManager.createTask(dto, creatorId);
    }

    updateTask(
        id: string,
        dto: UpdateFollowupTaskDto,
        actor?: { id: string; roleCodes?: string[] },
    ): Promise<FollowupTaskEntity> {
        return this.taskManager.updateTask(id, dto, actor);
    }

    completeTask(
        id: string,
        notes?: string,
        actor?: { id: string; roleCodes?: string[] },
    ): Promise<FollowupTaskEntity> {
        return this.taskManager.completeTask(id, notes, actor);
    }

    /**
     * 取消跟进任务（pending/in_progress → cancelled）
     * 设计意图：终态保护，已 completed/cancelled 的任务不可取消
     */
    cancelTask(
        id: string,
        reason?: string,
        actor?: { id: string; roleCodes?: string[] },
    ): Promise<FollowupTaskEntity> {
        return this.taskManager.cancelTask(id, reason, actor);
    }

    /**
     * 推送即将到期任务的提醒通知（供定时任务调用）
     */
    sendDueSoonReminders(withinHours = 1): Promise<number> {
        return this.taskManager.sendDueSoonReminders(withinHours);
    }

    getTasks(
        filter: Parameters<FollowupTaskManagerService['getTasks']>[0],
        actor?: { id: string; roleCodes?: string[] },
    ) {
        return this.taskManager.getTasks(filter, actor);
    }

    getTask(id: string, actor?: { id: string; roleCodes?: string[] }): Promise<FollowupTaskEntity> {
        return this.taskManager.getTask(id, actor);
    }

    /**
     * 查询某成员的今日待跟进任务（由 follow-up 模块迁入）
     */
    listTodayTasks(userId: string): Promise<FollowupTaskEntity[]> {
        return this.taskManager.listTodayTasks(userId);
    }

    /**
     * 获取任务维度的转化漏斗统计（由 follow-up 模块迁入）
     */
    getFunnelStats(options?: { startDate?: string; endDate?: string }) {
        return this.taskManager.getFunnelStats(options);
    }

    // ===== 客户管理 =====
    searchCustomers(keyword: string, limit?: number) {
        return this.taskManager.searchCustomers(keyword, limit);
    }

    getCustomer(id: string): Promise<CustomerEntity> {
        return this.taskManager.getCustomer(id);
    }

    createCustomer(dto: CreateCustomerDto): Promise<CustomerEntity> {
        return this.taskManager.createCustomer({
            leadId: dto.leadId ?? null,
            name: dto.name,
            contactInfo: dto.contactInfo ?? null,
            platform: dto.platform,
            source: dto.source ?? null,
            tags: dto.tags ?? [],
            stage: 'lead',
        });
    }

    // ===== 沟通记录 + 转化追踪 =====
    addCommunicationRecord(
        customerId: string,
        dto: AddCommunicationDto,
        operatorId?: string,
    ): Promise<CommunicationRecordEntity> {
        return this.communication.addCommunicationRecord(customerId, dto, operatorId);
    }

    getCommunicationHistory(customerId: string, page?: number, pageSize?: number) {
        return this.communication.getCommunicationHistory(customerId, page, pageSize);
    }

    trackConversion(customerId: string, dto: TrackConversionDto) {
        return this.communication.trackConversion(customerId, dto);
    }

    getStatistics() {
        return this.communication.getStatistics();
    }

    // ===== AI 话术生成 =====
    generateScript(dto: GenerateScriptDto, actor?: { id: string; roleCodes?: string[] }) {
        return this.scriptGen.generateScript(dto, actor);
    }
}
