import {
    Injectable,
    NotFoundException,
    BadRequestException,
    Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { ContactTagEntity, TagDimension } from './entities/contact-tag.entity';
import { ContactTagGroupEntity } from './entities/tag-group.entity';
import { TagRuleEntity } from './entities/tag-rule.entity';
import { CustomerProfileEntity } from './entities/customer-profile.entity';
import { ExternalContactEntity } from './entities/external-contact.entity';
import { StaffEntity } from './entities/staff.entity';
import {
    CreateTagDto,
    UpdateTagDto,
    CreateTagGroupDto,
    UpdateTagGroupDto,
    CreateTagRuleDto,
    UpdateTagRuleDto,
    BatchTagContactsDto,
    UpdateCustomerProfileDto,
} from './dto/tag.dto';

/**
 * 单租户模式下的默认租户 ID（与 ScrmService 保持一致）。
 */
const DEFAULT_TENANT_ID = 'default';

/**
 * TagService — 客户标签体系 + 自动打标签规则引擎 + 客户画像。
 *
 * 设计意图：
 * 1. 标签管理：CRUD + 分组 + 批量操作
 * 2. 自动打标签：规则引擎评估客户条件，命中后自动打标签
 * 3. 客户画像：基于标签和行为数据构建 360° 画像
 * 4. 单租户模式：原 TenantQueryHelper 已移除，查询直接基于 Repository 进行
 *
 * 路径前缀：/api/scrm/tags
 */
@Injectable()
export class TagService {
    private readonly logger = new Logger(TagService.name);

    constructor(
        @InjectRepository(ContactTagEntity)
        private readonly tagRepo: Repository<ContactTagEntity>,
        @InjectRepository(ContactTagGroupEntity)
        private readonly groupRepo: Repository<ContactTagGroupEntity>,
        @InjectRepository(TagRuleEntity)
        private readonly ruleRepo: Repository<TagRuleEntity>,
        @InjectRepository(CustomerProfileEntity)
        private readonly profileRepo: Repository<CustomerProfileEntity>,
        @InjectRepository(ExternalContactEntity)
        private readonly contactRepo: Repository<ExternalContactEntity>,
        // Task 4.2 第 6 跳：影子联系人默认归属在职员工（手动导入路径，不依赖企微）
        @InjectRepository(StaffEntity)
        private readonly staffRepo: Repository<StaffEntity>,
    ) { }

    // ── 标签 CRUD ──

    async createTag(dto: CreateTagDto): Promise<ContactTagEntity> {
        const tenantId = this.requireTenantId();
        const existing = await this.tagRepo.findOne({ where: { code: dto.code } });
        if (existing) {
            throw new BadRequestException(`标签编码 ${dto.code} 已存在`);
        }
        const tag = this.tagRepo.create({
            tenantId,
            name: dto.name,
            code: dto.code,
            dimension: dto.dimension ?? 'custom',
            groupId: dto.groupId ?? null,
            color: dto.color ?? '#4A6FA5',
            description: dto.description ?? null,
            isSystem: false,
            sortOrder: dto.sortOrder ?? 0,
            contactCount: 0,
        });
        await this.tagRepo.save(tag);
        return tag;
    }

    async findAllTags(dimension?: string): Promise<ContactTagEntity[]> {
        if (dimension) {
            return this.tagRepo.find({ where: { dimension: dimension as TagDimension } });
        }
        return this.tagRepo.find({});
    }

    async findTagById(id: string): Promise<ContactTagEntity> {
        const tag = await this.tagRepo.findOne({ where: { id } });
        if (!tag) {
            throw new NotFoundException(`标签 ${id} 不存在`);
        }
        return tag;
    }

    async updateTag(id: string, dto: UpdateTagDto): Promise<ContactTagEntity> {
        const tag = await this.findTagById(id);
        if (dto.name !== undefined) tag.name = dto.name;
        if (dto.color !== undefined) tag.color = dto.color;
        if (dto.description !== undefined) tag.description = dto.description;
        if (dto.sortOrder !== undefined) tag.sortOrder = dto.sortOrder;
        await this.tagRepo.save(tag);
        return tag;
    }

    async removeTag(id: string): Promise<void> {
        const tag = await this.findTagById(id);
        await this.tagRepo.remove(tag);
    }

    // ── 标签分组 ──

    async createGroup(dto: CreateTagGroupDto): Promise<ContactTagGroupEntity> {
        const tenantId = this.requireTenantId();
        const existing = await this.groupRepo.findOne({ where: { code: dto.code } });
        if (existing) {
            throw new BadRequestException(`分组编码 ${dto.code} 已存在`);
        }
        const group = this.groupRepo.create({
            tenantId,
            name: dto.name,
            code: dto.code,
            description: dto.description ?? null,
            sortOrder: dto.sortOrder ?? 0,
        });
        await this.groupRepo.save(group);
        return group;
    }

    async findAllGroups(): Promise<ContactTagGroupEntity[]> {
        return this.groupRepo.find({});
    }

    async updateGroup(id: string, dto: UpdateTagGroupDto): Promise<ContactTagGroupEntity> {
        const group = await this.groupRepo.findOne({ where: { id } });
        if (!group) {
            throw new NotFoundException(`分组 ${id} 不存在`);
        }
        if (dto.name !== undefined) group.name = dto.name;
        if (dto.description !== undefined) group.description = dto.description;
        if (dto.sortOrder !== undefined) group.sortOrder = dto.sortOrder;
        await this.groupRepo.save(group);
        return group;
    }

    async removeGroup(id: string): Promise<void> {
        const group = await this.groupRepo.findOne({ where: { id } });
        if (!group) {
            throw new NotFoundException(`分组 ${id} 不存在`);
        }
        // 解除分组下标签的关联
        const tags = await this.tagRepo.find({ where: { groupId: id } });
        for (const tag of tags) {
            tag.groupId = null;
            await this.tagRepo.save(tag);
        }
        await this.groupRepo.remove(group);
    }

    // ── 标签规则引擎 ──

    async createRule(dto: CreateTagRuleDto): Promise<TagRuleEntity> {
        const tenantId = this.requireTenantId();
        const rule = this.ruleRepo.create({
            tenantId,
            name: dto.name,
            description: dto.description ?? null,
            triggerType: dto.triggerType,
            conditions: JSON.stringify(dto.conditions),
            targetTagIds: JSON.stringify(dto.targetTagIds),
            cronExpr: dto.cronExpr ?? null,
            status: 'active',
            hitCount: 0,
            lastExecutedAt: null,
        });
        await this.ruleRepo.save(rule);
        return rule;
    }

    async findAllRules(): Promise<TagRuleEntity[]> {
        return this.ruleRepo.find({});
    }

    async updateRule(id: string, dto: UpdateTagRuleDto): Promise<TagRuleEntity> {
        const rule = await this.ruleRepo.findOne({ where: { id } });
        if (!rule) {
            throw new NotFoundException(`规则 ${id} 不存在`);
        }
        if (dto.name !== undefined) rule.name = dto.name;
        if (dto.description !== undefined) rule.description = dto.description;
        if (dto.conditions !== undefined) rule.conditions = JSON.stringify(dto.conditions);
        if (dto.targetTagIds !== undefined) rule.targetTagIds = JSON.stringify(dto.targetTagIds);
        if (dto.cronExpr !== undefined) rule.cronExpr = dto.cronExpr;
        if (dto.status !== undefined) rule.status = dto.status;
        await this.ruleRepo.save(rule);
        return rule;
    }

    async removeRule(id: string): Promise<void> {
        const rule = await this.ruleRepo.findOne({ where: { id } });
        if (!rule) {
            throw new NotFoundException(`规则 ${id} 不存在`);
        }
        await this.ruleRepo.remove(rule);
    }

    /**
     * 执行规则引擎：评估所有 active 规则，命中则自动打标签。
     */
    async executeRules(): Promise<{ evaluated: number; hit: number }> {
        const rules = await this.ruleRepo.find({ where: { status: 'active' } });
        let hitCount = 0;
        for (const rule of rules) {
            const matchedContactIds = await this.evaluateRule(rule);
            if (matchedContactIds.length > 0) {
                await this.applyTagsToContacts(matchedContactIds, JSON.parse(rule.targetTagIds));
                rule.hitCount += matchedContactIds.length;
                rule.lastExecutedAt = new Date();
                await this.ruleRepo.save(rule);
                hitCount += matchedContactIds.length;
            }
        }
        return { evaluated: rules.length, hit: hitCount };
    }

    private async evaluateRule(rule: TagRuleEntity): Promise<string[]> {
        const conditions = JSON.parse(rule.conditions) as Array<{
            field: string;
            op: string;
            value: string | number | boolean | Array<string | number>;
        }>;
        const contacts = await this.contactRepo.find({});
        const matched: string[] = [];
        for (const contact of contacts) {
            const profile = await this.profileRepo.findOne({
                where: { externalContactId: contact.id },
            });
            const profileData = profile ? JSON.parse(profile.profile) : {};
            const allMatch = conditions.every((cond) =>
                this.evaluateCondition(cond, contact, profileData),
            );
            if (allMatch) matched.push(contact.id);
        }
        return matched;
    }

    private evaluateCondition(
        cond: {
            field: string;
            op: string;
            value: string | number | boolean | Array<string | number>;
        },
        contact: ExternalContactEntity,
        profile: Record<string, unknown>,
    ): boolean {
        const fieldValue = this.getFieldValue(cond.field, contact, profile);
        if (fieldValue === undefined || fieldValue === null) return false;
        switch (cond.op) {
            case 'eq':
                return fieldValue === cond.value;
            case 'neq':
                return fieldValue !== cond.value;
            case 'gt':
                return Number(fieldValue) > Number(cond.value);
            case 'lt':
                return Number(fieldValue) < Number(cond.value);
            case 'gte':
                return Number(fieldValue) >= Number(cond.value);
            case 'lte':
                return Number(fieldValue) <= Number(cond.value);
            case 'in':
                return Array.isArray(cond.value) && cond.value.includes(fieldValue as string | number);
            case 'contains':
                return String(fieldValue).includes(String(cond.value));
            default:
                return false;
        }
    }

    private getFieldValue(
        field: string,
        contact: ExternalContactEntity,
        profile: Record<string, unknown>,
    ): unknown {
        if (field in contact) return contact[field as keyof ExternalContactEntity];
        if (field in profile) return profile[field];
        return undefined;
    }

    async applyTagsToContacts(contactIds: string[], tagIds: string[]): Promise<void> {
        const contacts = await this.contactRepo.find({
            where: { id: In(contactIds) },
        });
        for (const contact of contacts) {
            const existingTags = JSON.parse(contact.tagIds) as string[];
            const merged = Array.from(new Set([...existingTags, ...tagIds]));
            contact.tagIds = JSON.stringify(merged);
            await this.contactRepo.save(contact);
        }
        // 更新标签关联客户数
        const tags = await this.tagRepo.find({ where: { id: In(tagIds) } });
        for (const tag of tags) {
            const count = await this.contactRepo
                .createQueryBuilder('c')
                .where('c.tag_ids LIKE :pattern', { pattern: `%"${tag.id}"%` })
                .getCount();
            tag.contactCount = count;
            await this.tagRepo.save(tag);
        }
    }

    async batchTagContacts(dto: BatchTagContactsDto): Promise<{ updated: number }> {
        await this.applyTagsToContacts(dto.contactIds, dto.tagIds);
        return { updated: dto.contactIds.length };
    }

    /**
     * Task 4.2 第 6 跳：按闭环客户 ID 打 SCRM 标签（贯通 cf_customers ↔ scrm_external_contacts）
     *
     * 设计意图：
     *   - 企微 contact_sync 显式未实现（capabilities 注册表登记，POST /scrm/contacts/sync 返回 501），
     *     本方法走"手动/已有数据源"路径：按 customerId 查找既有外部联系人；不存在时以
     *     source='import' 落一条本地影子联系人（externalUserId='local:<customerId>'），
     *     保证任何闭环客户都能进入 SCRM 标签体系，不依赖企微对接
     *   - 影子联系人默认归属第一个在职员工（status='active'）；无任何员工记录时显式 400，
     *     优于静默丢标签
     *   - 打标签复用 applyTagsToContacts（含标签 contactCount 回写），不重复实现
     */
    async tagCustomerFromLoop(params: {
        customerId: string;
        tagIds: string[];
        leadId?: string;
        name?: string;
    }): Promise<{ contactId: string; tagIds: string[] }> {
        const tenantId = this.requireTenantId();
        if (params.tagIds.length === 0) {
            throw new BadRequestException('tagIds 不能为空');
        }
        let contact = await this.contactRepo.findOne({
            where: { customerId: params.customerId },
        });
        if (!contact) {
            const staff = await this.staffRepo.findOne({ where: { status: 'active' } });
            if (!staff) {
                throw new BadRequestException(
                    'SCRM 无在职员工记录，无法为闭环客户建立影子联系人；请先创建员工档案',
                );
            }
            contact = this.contactRepo.create({
                tenantId,
                externalUserId: `local:${params.customerId}`,
                staffId: staff.id,
                name: params.name ?? `闭环客户-${params.customerId.slice(0, 8)}`,
                remark: null,
                avatar: null,
                source: 'import',
                status: 'active',
                tagIds: '[]',
                addedAt: new Date(),
                lastSyncedAt: new Date(),
                extra: JSON.stringify({ origin: 'customer-loop', customerId: params.customerId }),
            });
            await this.contactRepo.save(contact);
            this.logger.log(
                `已为闭环客户创建影子联系人: customerId=${params.customerId}, contact=${contact.id}`,
            );
        }
        // 挂接闭环身份（已有联系人缺失关联列时补齐，幂等）
        if (!contact.customerId || !contact.leadId) {
            contact.customerId = contact.customerId ?? params.customerId;
            contact.leadId = contact.leadId ?? params.leadId ?? null;
            await this.contactRepo.save(contact);
        }
        await this.applyTagsToContacts([contact.id], params.tagIds);
        const fresh = await this.contactRepo.findOne({ where: { id: contact.id } });
        const merged = JSON.parse(fresh?.tagIds ?? '[]') as string[];
        return { contactId: contact.id, tagIds: merged };
    }

    // ── 客户画像 ──

    async getProfile(contactId: string): Promise<CustomerProfileEntity> {
        const profile = await this.profileRepo.findOne({
            where: { externalContactId: contactId },
        });
        if (profile) return profile;
        // 自动创建空档案
        return this.initProfile(contactId);
    }

    async initProfile(contactId: string): Promise<CustomerProfileEntity> {
        const tenantId = this.requireTenantId();
        const profile = this.profileRepo.create({
            tenantId,
            externalContactId: contactId,
            score: 0,
            rfmScore: null,
            tier: null,
            profile: '{}',
            lastUpdatedAt: new Date(),
        });
        await this.profileRepo.save(profile);
        return profile;
    }

    async updateProfile(
        contactId: string,
        dto: UpdateCustomerProfileDto,
    ): Promise<CustomerProfileEntity> {
        let profile = await this.profileRepo.findOne({
            where: { externalContactId: contactId },
        });
        if (!profile) {
            profile = await this.initProfile(contactId);
        }
        if (dto.score !== undefined) profile.score = dto.score;
        if (dto.rfmScore !== undefined) profile.rfmScore = dto.rfmScore;
        if (dto.tier !== undefined) profile.tier = dto.tier;
        if (dto.profile !== undefined) profile.profile = JSON.stringify(dto.profile);
        profile.lastUpdatedAt = new Date();
        await this.profileRepo.save(profile);
        return profile;
    }

    /**
     * 标签分布统计：返回每个标签关联的客户数。
     */
    async getTagDistribution(): Promise<Array<{ tagId: string; tagName: string; count: number }>> {
        const tags = await this.tagRepo.find({});
        return tags.map((tag: ContactTagEntity) => ({
            tagId: tag.id,
            tagName: tag.name,
            count: tag.contactCount,
        }));
    }

    /**
     * 单租户模式下返回固定租户 ID。
     * 多租户模块已下线，此处保留方法以维持调用点简洁，统一填充 'default'。
     */
    private requireTenantId(): string {
        return DEFAULT_TENANT_ID;
    }
}
