import {
    IsString,
    IsOptional,
    IsEnum,
    IsInt,
    IsArray,
    MaxLength,
    Min,
    IsBoolean,
} from 'class-validator';

/**
 * 客户来源枚举校验。
 */
export enum ContactSourceEnum {
    QR_CODE = 'qr_code',
    SHARE = 'share',
    GROUP = 'group',
    IMPORT = 'import',
    OTHER = 'other',
}

/**
 * 客户状态枚举校验。
 */
export enum ContactStatusEnum {
    ACTIVE = 'active',
    LOST = 'lost',
    TRANSFERRED = 'transferred',
    BLACKLISTED = 'blacklisted',
}

/**
 * 创建外部联系人 DTO。
 */
export class CreateExternalContactDto {
    @IsString()
    @MaxLength(128)
    externalUserId: string;

    @IsString()
    staffId: string;

    @IsString()
    @MaxLength(128)
    name: string;

    @IsOptional()
    @IsString()
    @MaxLength(128)
    remark?: string;

    @IsOptional()
    @IsString()
    @MaxLength(512)
    avatar?: string;

    @IsOptional()
    @IsEnum(ContactSourceEnum)
    source?: 'qr_code' | 'share' | 'group' | 'import' | 'other';

    @IsOptional()
    @IsArray()
    tagIds?: string[];

    @IsOptional()
    addedAt?: Date;
}

/**
 * 更新外部联系人 DTO。
 */
export class UpdateExternalContactDto {
    @IsOptional()
    @IsString()
    @MaxLength(128)
    name?: string;

    @IsOptional()
    @IsString()
    @MaxLength(128)
    remark?: string;

    @IsOptional()
    @IsEnum(ContactStatusEnum)
    status?: 'active' | 'lost' | 'transferred' | 'blacklisted';

    @IsOptional()
    @IsArray()
    tagIds?: string[];
}

/**
 * 创建员工 DTO。
 */
export class CreateStaffDto {
    @IsString()
    @MaxLength(128)
    userid: string;

    @IsString()
    @MaxLength(128)
    name: string;

    @IsOptional()
    @IsString()
    @MaxLength(512)
    avatar?: string;

    @IsOptional()
    @IsArray()
    department?: string[];

    @IsOptional()
    @IsString()
    @MaxLength(128)
    position?: string;

    @IsOptional()
    @IsString()
    @MaxLength(32)
    mobile?: string;

    @IsOptional()
    @IsInt()
    @Min(0)
    maxContacts?: number;
}

/**
 * 更新员工 DTO。
 */
export class UpdateStaffDto {
    @IsOptional()
    @IsString()
    @MaxLength(128)
    name?: string;

    @IsOptional()
    @IsString()
    @MaxLength(512)
    avatar?: string;

    @IsOptional()
    @IsArray()
    department?: string[];

    @IsOptional()
    @IsString()
    @MaxLength(128)
    position?: string;

    @IsOptional()
    @IsString()
    @MaxLength(32)
    mobile?: string;

    @IsOptional()
    @IsEnum({ ACTIVE: 'active', RESIGNED: 'resigned', SUSPENDED: 'suspended' } as const)
    status?: 'active' | 'resigned' | 'suspended';

    @IsOptional()
    @IsInt()
    @Min(0)
    maxContacts?: number;
}

/**
 * 客户继承（转交）DTO。
 */
export class TransferContactsDto {
    @IsString()
    fromStaffId: string;

    @IsString()
    toStaffId: string;

    @IsOptional()
    @IsArray()
    contactIds?: string[];

    @IsOptional()
    @IsString()
    reason?: string;
}

/**
 * 敏感词配置 DTO。
 */
export class SensitiveWordConfigDto {
    @IsArray()
    keywords: string[];

    @IsArray()
    sensitiveWords: string[];

    @IsOptional()
    @IsBoolean()
    enableAlert?: boolean;
}

/**
 * 聊天记录查询 DTO。
 */
export class QueryChatRecordsDto {
    @IsOptional()
    @IsString()
    staffId?: string;

    @IsOptional()
    @IsString()
    externalUserId?: string;

    @IsOptional()
    @IsString()
    status?: 'normal' | 'keyword_alert' | 'sensitive_alert' | 'reviewed';

    @IsOptional()
    @IsInt()
    @Min(1)
    page?: number;

    @IsOptional()
    @IsInt()
    @Min(1)
    limit?: number;
}
