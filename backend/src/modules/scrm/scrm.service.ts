import {
    Injectable,
    NotFoundException,
    BadRequestException,
    Logger,
    NotImplementedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ExternalContactEntity } from './entities/external-contact.entity';
import { StaffEntity } from './entities/staff.entity';
import {
    CreateExternalContactDto,
    UpdateExternalContactDto,
    CreateStaffDto,
    UpdateStaffDto,
    TransferContactsDto,
    QueryChatRecordsDto,
} from './dto/scrm.dto';
import { ChatRecordEntity } from './entities/chat-record.entity';

/**
 * 单租户模式下的默认租户 ID。
 *
 * 设计意图：
 *   归因/多租户模块已下线，但数据库实体仍保留 tenant_id 字段（NOT NULL），
 *   因此所有写入操作统一填充 'default'，保证数据完整性。
 *   后续若重新引入多租户，可在此处替换为请求上下文注入。
 */
const DEFAULT_TENANT_ID = 'default';

/**
 * ScrmService — 企微 SCRM 核心业务：员工/客户/沟通记录/客户继承。
 *
 * 设计意图：
 * 1. 客户同步：支持手动新增 + 企微回调增量同步
 * 2. 客户继承：员工离职 → 客户批量转交 + 资产继承
 * 3. 沟通记录：聊天记录同步 + 关键词/敏感词监控
 * 4. 单租户模式：原 TenantQueryHelper 已移除，查询直接基于 Repository 进行
 *
 * 路径前缀：/api/scrm
 */
@Injectable()
export class ScrmService {
    private readonly logger = new Logger(ScrmService.name);

    constructor(
        @InjectRepository(ExternalContactEntity)
        private readonly contactRepo: Repository<ExternalContactEntity>,
        @InjectRepository(StaffEntity)
        private readonly staffRepo: Repository<StaffEntity>,
        @InjectRepository(ChatRecordEntity)
        private readonly chatRepo: Repository<ChatRecordEntity>,
    ) { }

    // ── 员工管理 ──

    async createStaff(dto: CreateStaffDto): Promise<StaffEntity> {
        const tenantId = this.requireTenantId();
        const existing = await this.staffRepo.findOne({
            where: { userid: dto.userid },
        });
        if (existing) {
            throw new BadRequestException(`员工 ${dto.userid} 已存在`);
        }
        const staff = this.staffRepo.create({
            tenantId,
            userid: dto.userid,
            name: dto.name,
            avatar: dto.avatar ?? null,
            department: JSON.stringify(dto.department ?? []),
            position: dto.position ?? null,
            mobile: dto.mobile ?? null,
            status: 'active',
            onlineStatus: 'offline',
            maxContacts: dto.maxContacts ?? 5000,
            contactCount: 0,
            lastSyncedAt: null,
        });
        await this.staffRepo.save(staff);
        return staff;
    }

    async findAllStaff(): Promise<StaffEntity[]> {
        return this.staffRepo.find({});
    }

    async findStaffById(id: string): Promise<StaffEntity> {
        const staff = await this.staffRepo.findOne({ where: { id } });
        if (!staff) {
            throw new NotFoundException(`员工 ${id} 不存在`);
        }
        return staff;
    }

    async updateStaff(id: string, dto: UpdateStaffDto): Promise<StaffEntity> {
        const staff = await this.findStaffById(id);
        if (dto.department !== undefined) {
            staff.department = JSON.stringify(dto.department);
        }
        if (dto.name !== undefined) staff.name = dto.name;
        if (dto.avatar !== undefined) staff.avatar = dto.avatar;
        if (dto.position !== undefined) staff.position = dto.position;
        if (dto.mobile !== undefined) staff.mobile = dto.mobile;
        if (dto.status !== undefined) staff.status = dto.status;
        if (dto.maxContacts !== undefined) staff.maxContacts = dto.maxContacts;
        await this.staffRepo.save(staff);
        return staff;
    }

    async removeStaff(id: string): Promise<void> {
        const staff = await this.findStaffById(id);
        await this.staffRepo.remove(staff);
    }

    /**
     * 客户继承：员工离职 → 客户转交。
     */
    async transferContacts(dto: TransferContactsDto): Promise<{ transferred: number }> {
        const fromStaff = await this.findStaffById(dto.fromStaffId);
        const toStaff = await this.findStaffById(dto.toStaffId);
        if (fromStaff.id === toStaff.id) {
            throw new BadRequestException('源员工与目标员工不能相同');
        }
        const qb = this.contactRepo.createQueryBuilder('c');
        qb.andWhere('c.staff_id = :staffId', { staffId: dto.fromStaffId });
        qb.andWhere('c.status = :status', { status: 'active' });
        if (dto.contactIds && dto.contactIds.length > 0) {
            qb.andWhere('c.id IN (:...ids)', { ids: dto.contactIds });
        }
        const contacts = await qb.getMany();
        for (const contact of contacts) {
            contact.staffId = toStaff.id;
            contact.status = 'transferred';
            await this.contactRepo.save(contact);
        }
        // 更新员工客户数
        fromStaff.contactCount = Math.max(0, fromStaff.contactCount - contacts.length);
        toStaff.contactCount += contacts.length;
        await this.staffRepo.save([fromStaff, toStaff]);
        this.logger.log(
            `客户继承完成：${fromStaff.name} → ${toStaff.name}，共 ${contacts.length} 位客户`,
        );
        return { transferred: contacts.length };
    }

    // ── 客户管理 ──

    async createContact(dto: CreateExternalContactDto): Promise<ExternalContactEntity> {
        const tenantId = this.requireTenantId();
        const staff = await this.findStaffById(dto.staffId);
        const existing = await this.contactRepo.findOne({
            where: { externalUserId: dto.externalUserId },
        });
        if (existing) {
            throw new BadRequestException(`客户 ${dto.externalUserId} 已存在`);
        }
        const contact = this.contactRepo.create({
            tenantId,
            externalUserId: dto.externalUserId,
            staffId: dto.staffId,
            name: dto.name,
            remark: dto.remark ?? null,
            avatar: dto.avatar ?? null,
            source: dto.source ?? 'other',
            status: 'active',
            tagIds: JSON.stringify(dto.tagIds ?? []),
            addedAt: dto.addedAt ?? new Date(),
            lastSyncedAt: new Date(),
            extra: '{}',
        });
        await this.contactRepo.save(contact);
        staff.contactCount += 1;
        await this.staffRepo.save(staff);
        return contact;
    }

    async findAllContacts(query: {
        staffId?: string;
        status?: string;
        keyword?: string;
        page?: number;
        limit?: number;
    }): Promise<{ items: ExternalContactEntity[]; total: number }> {
        const page = query.page ?? 1;
        const limit = Math.min(query.limit ?? 20, 100);
        const qb = this.contactRepo.createQueryBuilder('c');
        if (query.staffId) {
            qb.andWhere('c.staff_id = :staffId', { staffId: query.staffId });
        }
        if (query.status) {
            qb.andWhere('c.status = :status', { status: query.status });
        }
        if (query.keyword) {
            qb.andWhere('(c.name LIKE :kw OR c.remark LIKE :kw OR c.external_userid LIKE :kw)', {
                kw: `%${query.keyword}%`,
            });
        }
        qb.orderBy('c.createdAt', 'DESC')
            .skip((page - 1) * limit)
            .take(limit);
        const [items, total] = await qb.getManyAndCount();
        return { items, total };
    }

    async findContactById(id: string): Promise<ExternalContactEntity> {
        const contact = await this.contactRepo.findOne({ where: { id } });
        if (!contact) {
            throw new NotFoundException(`客户 ${id} 不存在`);
        }
        return contact;
    }

    async updateContact(id: string, dto: UpdateExternalContactDto): Promise<ExternalContactEntity> {
        const contact = await this.findContactById(id);
        if (dto.name !== undefined) contact.name = dto.name;
        if (dto.remark !== undefined) contact.remark = dto.remark;
        if (dto.status !== undefined) contact.status = dto.status;
        if (dto.tagIds !== undefined) contact.tagIds = JSON.stringify(dto.tagIds);
        await this.contactRepo.save(contact);
        return contact;
    }

    async removeContact(id: string): Promise<void> {
        const contact = await this.findContactById(id);
        await this.contactRepo.remove(contact);
    }

    /**
     * 同步企微外部联系人（增量）。
     *
     * P1-10.5：原为占位实现（仅记日志返回 0），现显式禁用并抛 NotImplementedException。
     * 设计意图：spec 允许"实化或显式禁用"二选一；鉴于企微 API 对接工作量较大
     *   且需要企微企业 ID / 应用 Secret 等运行时凭据，本任务选择显式禁用路径。
     * 后续如需启用，应在此处对接企微开放 API（https://developer.work.weixin.qq.com/）。
     *
     * 路由 POST /scrm/contacts/sync 由 ScrmController 暴露，请求将收到 501 Not Implemented。
     */
    async syncContactsFromWeWork(): Promise<{ synced: number }> {
        this.logger.warn('企微客户同步功能未实现，已显式禁用（抛出 NotImplementedException）');
        throw new NotImplementedException(
            '企微外部联系人同步功能未实现（P1-10.5 显式禁用），如需启用请对接企微开放 API',
        );
    }

    // ── 沟通记录 ──

    async findChatRecords(dto: QueryChatRecordsDto): Promise<{
        items: ChatRecordEntity[];
        total: number;
    }> {
        const page = dto.page ?? 1;
        const limit = Math.min(dto.limit ?? 20, 100);
        const qb = this.chatRepo.createQueryBuilder('r');
        if (dto.staffId) {
            qb.andWhere('r.staff_id = :staffId', { staffId: dto.staffId });
        }
        if (dto.externalUserId) {
            qb.andWhere('r.external_userid = :extUid', { extUid: dto.externalUserId });
        }
        if (dto.status) {
            qb.andWhere('r.status = :status', { status: dto.status });
        }
        qb.orderBy('r.msgTime', 'DESC')
            .skip((page - 1) * limit)
            .take(limit);
        const [items, total] = await qb.getManyAndCount();
        return { items, total };
    }

    async reviewChatRecord(id: string, remark: string): Promise<ChatRecordEntity> {
        const record = await this.chatRepo.findOne({ where: { id } });
        if (!record) {
            throw new NotFoundException(`聊天记录 ${id} 不存在`);
        }
        record.status = 'reviewed';
        record.reviewRemark = remark;
        await this.chatRepo.save(record);
        return record;
    }

    /**
     * 单租户模式下返回固定租户 ID。
     * 多租户模块已下线，此处保留方法以维持调用点简洁，统一填充 'default'。
     */
    private requireTenantId(): string {
        return DEFAULT_TENANT_ID;
    }
}
