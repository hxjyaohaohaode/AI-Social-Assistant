import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ExternalContactEntity } from './entities/external-contact.entity';
import { StaffEntity } from './entities/staff.entity';
import { ChatRecordEntity } from './entities/chat-record.entity';
import { ContactTagEntity } from './entities/contact-tag.entity';
import { ContactTagGroupEntity } from './entities/tag-group.entity';
import { TagRuleEntity } from './entities/tag-rule.entity';
import { CustomerProfileEntity } from './entities/customer-profile.entity';
import { ScrmService } from './scrm.service';
import { TagService } from './tag.service';
import { ScrmController } from './scrm.controller';

/**
 * ScrmModule — 企微 SCRM + 客户标签体系 + 客户画像。
 *
 * 设计意图：
 * 1. Task 17: 企微 SCRM 集成（员工/客户/沟通记录/客户继承）
 * 2. Task 21: 客户标签体系（多维度标签 + 自动打标签 + 客户画像）
 * 3. 单租户模式：不再依赖 TenantModule，查询直接基于 Repository 进行
 *
 * 路径前缀：/api/scrm（含 /api/scrm/tags、/api/scrm/tag-groups、/api/scrm/tag-rules、/api/scrm/profiles）
 */
@Module({
    imports: [
        TypeOrmModule.forFeature([
            ExternalContactEntity,
            StaffEntity,
            ChatRecordEntity,
            ContactTagEntity,
            ContactTagGroupEntity,
            TagRuleEntity,
            CustomerProfileEntity,
        ]),
    ],
    controllers: [ScrmController],
    providers: [ScrmService, TagService],
    exports: [ScrmService, TagService],
})
export class ScrmModule { }
