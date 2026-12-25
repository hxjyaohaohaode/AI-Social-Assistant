import { Injectable, Logger, NotFoundException, BadRequestException, ForbiddenException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Like, LessThan } from 'typeorm';
import { FollowupTaskEntity } from '../entities/followup-task.entity';
import { CustomerEntity } from '../entities/customer.entity';
import { LeadEntity } from '../../lead-engine/lead.entity';
import {
    CreateFollowupTaskDto,
    UpdateFollowupTaskDto,
} from '../customer-followup.dto';
import { NotificationService } from '../../notification/notification.service';

/**
 * 跟进任务管理子服务
 *
 * 设计意图：
 *   将任务 CRUD 与状态流转逻辑从大 Service 中拆出，
 *   遵循单一职责原则，主 Service 仅做编排。
 *   支撑 12 步闭环中「客户跟进」环节。
 *
 * 新增能力（2026-07-18）：
 *   - cancelTask：取消任务（pending/in_progress → cancelled）
 *   - sendDueSoonReminders：定时推送即将到期任务的 WebSocket 提醒
 *
 * 信息时效：截至 2026-07-18
 */
@Injectable()
export class FollowupTaskManagerService {
    private readonly logger = new Logger(FollowupTaskManagerService.name);

    constructor(
        @InjectRepository(FollowupTaskEntity)
        private readonly taskRepo: Repository<FollowupTaskEntity>,
        @InjectRepository(CustomerEntity)
        private readonly customerRepo: Repository<CustomerEntity>,
        // Task 4.2 第 4 跳：跟进结果回写线索状态（仅注入实体仓库，不引入 lead-engine 服务依赖，避免循环）
        @InjectRepository(LeadEntity)
        private readonly leadRepo: Repository<LeadEntity>,
        @Optional()
        private readonly notificationService?: NotificationService,
    ) { }

    /**
     * 创建跟进任务
     * 设计意图：leadId 与 customerId 至少一个非空，否则任务无法关联到任何客户/线索
     * 2026-08-23 IDOR 修复：API 创建时未显式指派则默认 assignedTo=creatorId，
     * 保证新建任务有归属锚点（实体无 createdBy 列，以 assignedTo 为归属字段）。
     */
    async createTask(dto: CreateFollowupTaskDto, creatorId?: string): Promise<FollowupTaskEntity> {
        if (!dto.leadId && !dto.customerId) {
            throw new NotFoundException('创建任务需要 leadId 或 customerId 至少一项');
        }
        if (dto.customerId) {
            await this.ensureCustomerExists(dto.customerId);
        }
        const entity = this.taskRepo.create({
            leadId: dto.leadId ?? null,
            customerId: dto.customerId ?? null,
            title: dto.title,
            description: dto.description ?? null,
            dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
            priority: dto.priority ?? 'medium',
            status: 'pending',
            assignedTo: dto.assignedTo ?? creatorId ?? null,
        });
        const saved = await this.taskRepo.save(entity);
        this.logger.log(`跟进任务已创建: ${saved.id} (${saved.title})`);
        return saved;
    }

    async updateTask(
        id: string,
        dto: UpdateFollowupTaskDto,
        actor?: { id: string; roleCodes?: string[] },
    ): Promise<FollowupTaskEntity> {
        const task = await this.getTaskOrThrow(id);
        this.assertTaskOwnership(task, actor);
        if (dto.title !== undefined) task.title = dto.title;
        if (dto.description !== undefined) task.description = dto.description;
        if (dto.dueDate !== undefined) task.dueDate = dto.dueDate ? new Date(dto.dueDate) : null;
        if (dto.priority !== undefined) task.priority = dto.priority;
        if (dto.status !== undefined) task.status = dto.status;
        if (dto.assignedTo !== undefined) task.assignedTo = dto.assignedTo;
        if (dto.actualScript !== undefined) task.actualScript = dto.actualScript;
        if (dto.notes !== undefined) task.notes = dto.notes;
        const saved = await this.taskRepo.save(task);
        this.logger.log(`跟进任务已更新: ${id}`);
        return saved;
    }

    /**
     * 标记任务完成
     * 2026-08-23 IDOR 修复：归属校验（FollowupTaskEntity.assignedTo）
     */
    async completeTask(
        id: string,
        notes?: string,
        actor?: { id: string; roleCodes?: string[] },
    ): Promise<FollowupTaskEntity> {
        const task = await this.getTaskOrThrow(id);
        this.assertTaskOwnership(task, actor);
        task.status = 'completed';
        task.completedAt = new Date();
        if (notes !== undefined) task.notes = notes;
        const saved = await this.taskRepo.save(task);
        this.logger.log(`跟进任务已完成: ${id}`);
        // Task 4.2 第 4 跳：跟进结果回写线索状态（contacted → qualified）
        await this.syncLeadStatusAfterCompletion(task);
        return saved;
    }

    /**
     * Task 4.2 第 4 跳：跟进任务完成后回写线索状态
     *
     * 设计意图：
     *   - 任务完成 → 线索状态前移 contacted → qualified（跟进完成视为线索合格）；
     *     converted 终态由转化事件（conversion-tracking.recordEvent）回写，此处不越权
     *   - 仅前移不回退：线索已 converted/lost 时不覆盖终态
     *   - 回写失败仅记日志不抛出：任务完成是主流程，状态同步为尽力而为的副作用
     *   - 取消（cancelTask）不回写：取消常伴随重新分配/重建任务，线索状态保留现场
     */
    private async syncLeadStatusAfterCompletion(task: FollowupTaskEntity): Promise<void> {
        if (!task.leadId) return;
        try {
            const lead = await this.leadRepo.findOne({ where: { id: task.leadId } });
            if (!lead) return;
            if (lead.status === 'contacted') {
                lead.status = 'qualified';
                await this.leadRepo.save(lead);
                this.logger.log(
                    `线索 ${task.leadId} 状态回写: contacted → qualified（任务 ${task.id} 完成）`,
                );
            }
        } catch (error) {
            this.logger.error(`回写线索状态失败: task=${task.id}, ${(error as Error).message}`);
        }
    }

    /**
     * 取消跟进任务
     *
     * 设计意图：
     *   - 仅允许 pending / in_progress 状态的任务被取消（completed/cancelled 是终态，不可回退）
     *   - 取消时记录原因，便于后续审计与回溯
     *   - 状态机保护：避免已完成的任务被误取消
     * 2026-08-23 IDOR 修复：归属校验（assignedTo）
     */
    async cancelTask(
        id: string,
        reason?: string,
        actor?: { id: string; roleCodes?: string[] },
    ): Promise<FollowupTaskEntity> {
        const task = await this.getTaskOrThrow(id);
        this.assertTaskOwnership(task, actor);
        if (task.status === 'completed' || task.status === 'cancelled') {
            throw new BadRequestException(
                `任务 ${id} 当前状态为 ${task.status}，无法取消（终态不可回退）`,
            );
        }
        task.status = 'cancelled';
        if (reason) {
            const prefix = task.notes ? `${task.notes}\n` : '';
            task.notes = `${prefix}[取消原因 ${new Date().toISOString()}] ${reason}`;
        }
        const saved = await this.taskRepo.save(task);
        this.logger.log(`跟进任务已取消: ${id}, 原因: ${reason || '未提供'}`);
        return saved;
    }

    /**
     * 推送即将到期任务的提醒通知
     *
     * 设计意图：
     *   - 查询 dueDate 在未来 N 小时内、状态为 pending/in_progress 的任务
     *   - 通过 NotificationService 推送 WebSocket 通知给被分配人
     *   - 设计为定时任务调用（如每小时执行一次）
     *
     * @param withinHours 时间窗口（小时），默认 1
     * @returns 推送数量
     */
    async sendDueSoonReminders(withinHours = 1): Promise<number> {
        if (!this.notificationService) {
            this.logger.warn('NotificationService 未注入，跳过到期提醒');
            return 0;
        }
        const now = new Date();
        const deadline = new Date(now.getTime() + withinHours * 60 * 60 * 1000);
        const tasks = await this.taskRepo.find({
            where: [
                { status: 'pending', dueDate: LessThan(deadline) },
                { status: 'in_progress', dueDate: LessThan(deadline) },
            ],
            take: 100,
        });
        let pushed = 0;
        for (const task of tasks) {
            if (!task.assignedTo) continue;
            try {
                await this.notificationService.create(
                    task.assignedTo,
                    'followup_due_soon',
                    '跟进任务即将到期',
                    `任务「${task.title}」预计在 ${withinHours} 小时内到期`,
                    {
                        taskId: task.id,
                        leadId: task.leadId,
                        customerId: task.customerId,
                        dueDate: task.dueDate?.toISOString(),
                        priority: task.priority,
                    },
                );
                pushed++;
            } catch (error) {
                this.logger.error(
                    `推送到期提醒失败：task=${task.id}, ${(error as Error).message}`,
                );
            }
        }
        this.logger.log(
            `到期提醒推送完成：候选 ${tasks.length} 条，成功推送 ${pushed} 条`,
        );
        return pushed;
    }

    /**
     * 分页查询任务
     * 支持按 customerId / leadId / status / priority / assignedTo 过滤
     * 2026-08-23 IDOR 修复：非 super_admin 强制 assignedTo=actor.id（覆盖客户端传参，防枚举他人任务）
     */
    async getTasks(
        filter: {
            customerId?: string;
            leadId?: string;
            status?: string;
            priority?: string;
            assignedTo?: string;
            keyword?: string;
            page?: number;
            pageSize?: number;
            sortField?: 'dueDate' | 'priority' | 'createdAt';
            sortOrder?: 'ASC' | 'DESC';
        },
        actor?: { id: string; roleCodes?: string[] },
    ): Promise<{ items: FollowupTaskEntity[]; total: number }> {
        const page = Math.max(1, filter.page ?? 1);
        const pageSize = Math.min(100, Math.max(1, filter.pageSize ?? 20));

        // 归属收口：OWN 范围强制按本人查询（与 matrix-batch resolveScope 口径一致）
        const scopedAssignedTo =
            actor && !actor.roleCodes?.includes('super_admin')
                ? actor.id
                : filter.assignedTo;

        const qb = this.taskRepo.createQueryBuilder('task');
        if (filter.customerId) qb.andWhere('task.customerId = :customerId', { customerId: filter.customerId });
        if (filter.leadId) qb.andWhere('task.leadId = :leadId', { leadId: filter.leadId });
        if (filter.status) qb.andWhere('task.status = :status', { status: filter.status });
        if (filter.priority) qb.andWhere('task.priority = :priority', { priority: filter.priority });
        if (scopedAssignedTo) qb.andWhere('task.assignedTo = :assignedTo', { assignedTo: scopedAssignedTo });
        if (filter.keyword) {
            qb.andWhere(
                '(task.title LIKE :kw OR task.description LIKE :kw)',
                { kw: `%${filter.keyword}%` },
            );
        }

        const sortField = filter.sortField || 'createdAt';
        const sortOrder = filter.sortOrder || 'DESC';
        qb.orderBy(`task.${sortField}`, sortOrder)
            .skip((page - 1) * pageSize)
            .take(pageSize);

        const [items, total] = await qb.getManyAndCount();
        return { items, total };
    }

    async getTask(id: string, actor?: { id: string; roleCodes?: string[] }): Promise<FollowupTaskEntity> {
        const task = await this.getTaskOrThrow(id);
        this.assertTaskOwnership(task, actor);
        return task;
    }

    /**
     * 模糊查询客户（按名称）
     */
    async searchCustomers(keyword: string, limit = 20): Promise<CustomerEntity[]> {
        if (!keyword) {
            return this.customerRepo.find({ take: limit, order: { createdAt: 'DESC' } });
        }
        return this.customerRepo.find({
            where: { name: Like(`%${keyword}%`) },
            take: limit,
            order: { createdAt: 'DESC' },
        });
    }

    async getCustomer(id: string): Promise<CustomerEntity> {
        const customer = await this.customerRepo.findOne({ where: { id } });
        if (!customer) throw new NotFoundException(`客户不存在: ${id}`);
        return customer;
    }

    async createCustomer(data: Partial<CustomerEntity>): Promise<CustomerEntity> {
        const entity = this.customerRepo.create(data);
        const saved = await this.customerRepo.save(entity);
        this.logger.log(`客户已创建: ${saved.id} (${saved.name})`);
        return saved;
    }

    /**
     * 更新任务上的 AI 话术字段
     */
    async updateTaskAiScript(taskId: string, script: string): Promise<void> {
        await this.taskRepo.update(taskId, { aiScript: script });
    }

    /**
     * 查询某成员的今日待跟进任务
     *
     * 设计意图：
     *   1. 返回 assignedTo = userId 且状态为 pending / in_progress 的任务
     *   2. 按 dueDate 升序、priority 降序排序，便于用户优先处理最紧急任务
     *   3. 限定 take=50，防止极端数据量下返回过多任务
     *
     * 信息时效：截至 2026-07-18（由 follow-up 模块迁入）
     */
    async listTodayTasks(userId: string): Promise<FollowupTaskEntity[]> {
        return this.taskRepo.find({
            where: [
                { assignedTo: userId, status: 'pending' },
                { assignedTo: userId, status: 'in_progress' },
            ],
            order: { dueDate: 'ASC', priority: 'DESC', createdAt: 'DESC' },
            take: 50,
        });
    }

    /**
     * 获取任务维度的转化漏斗统计
     *
     * 设计意图：
     *   1. 基于 FollowupTaskEntity 的 status 字段计算漏斗
     *      - total: 全部任务
     *      - contacted: 已进入处理流程（in_progress + completed）
     *      - interested: 进行中
     *      - converted: 已完成
     *      - lost: 已取消
     *   2. 支持按 createdAt 范围筛选
     *   3. conversionRate 保留一位小数（百分比）
     *
     * 信息时效：截至 2026-07-18（由 follow-up 模块迁入）
     */
    async getFunnelStats(options?: {
        startDate?: string;
        endDate?: string;
    }): Promise<{
        total: number;
        contacted: number;
        interested: number;
        converted: number;
        lost: number;
        conversionRate: number;
    }> {
        const qb = this.taskRepo.createQueryBuilder('task');

        if (options?.startDate) {
            qb.andWhere('task.createdAt >= :startDate', {
                startDate: new Date(options.startDate),
            });
        }
        if (options?.endDate) {
            qb.andWhere('task.createdAt <= :endDate', {
                endDate: new Date(options.endDate),
            });
        }

        const tasks = await qb.getMany();
        const total = tasks.length;
        const contacted = tasks.filter(
            (t) => t.status === 'in_progress' || t.status === 'completed',
        ).length;
        const interested = tasks.filter((t) => t.status === 'in_progress').length;
        const converted = tasks.filter((t) => t.status === 'completed').length;
        const lost = tasks.filter((t) => t.status === 'cancelled').length;

        return {
            total,
            contacted,
            interested,
            converted,
            lost,
            conversionRate:
                total > 0 ? Math.round((converted / total) * 1000) / 10 : 0,
        };
    }

    private async getTaskOrThrow(id: string): Promise<FollowupTaskEntity> {
        const task = await this.taskRepo.findOne({ where: { id } });
        if (!task) throw new NotFoundException(`跟进任务不存在: ${id}`);
        return task;
    }

    /**
     * 数据归属断言（2026-08-23 IDOR 修复）：
     * FollowupTaskEntity 无 createdBy/userId 列，以 assignedTo 为归属锚点——
     * 非 super_admin（roleCodes）且 assignedTo !== actor.id 一律 ForbiddenException。
     * assignedTo 为 null 的历史数据 fail-closed（仅 super_admin 可见），需迁移回填。
     */
    private assertTaskOwnership(
        task: FollowupTaskEntity,
        actor?: { id: string; roleCodes?: string[] },
    ): void {
        if (!actor) return;
        if (actor.roleCodes?.includes('super_admin')) return;
        if (task.assignedTo !== actor.id) {
            throw new ForbiddenException('无权操作他人的跟进任务');
        }
    }

    private async ensureCustomerExists(customerId: string): Promise<void> {
        const exists = await this.customerRepo.exist({ where: { id: customerId } });
        if (!exists) throw new NotFoundException(`客户不存在: ${customerId}`);
    }
}
