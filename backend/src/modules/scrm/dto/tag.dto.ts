import {
    IsString,
    IsOptional,
    IsEnum,
    IsInt,
    IsArray,
    MaxLength,
    Min,
} from 'class-validator';

/**
 * 标签维度枚举校验。
 */
export enum TagDimensionEnum {
    BASIC = 'basic',
    BEHAVIOR = 'behavior',
    INTEREST = 'interest',
    VALUE = 'value',
    CUSTOM = 'custom',
}

/**
 * 规则触发类型枚举校验。
 */
export enum TagRuleTriggerEnum {
    BEHAVIOR = 'behavior',
    SCHEDULE = 'schedule',
    EVENT = 'event',
}

/**
 * 规则状态枚举校验。
 */
export enum TagRuleStatusEnum {
    ACTIVE = 'active',
    INACTIVE = 'inactive',
}

/**
 * 创建标签 DTO。
 */
export class CreateTagDto {
    @IsString()
    @MaxLength(64)
    name: string;

    @IsString()
    @MaxLength(64)
    code: string;

    @IsOptional()
    @IsEnum(TagDimensionEnum)
    dimension?: 'basic' | 'behavior' | 'interest' | 'value' | 'custom';

    @IsOptional()
    @IsString()
    groupId?: string;

    @IsOptional()
    @IsString()
    @MaxLength(16)
    color?: string;

    @IsOptional()
    @IsString()
    @MaxLength(256)
    description?: string;

    @IsOptional()
    @IsInt()
    @Min(0)
    sortOrder?: number;
}

/**
 * 更新标签 DTO。
 */
export class UpdateTagDto {
    @IsOptional()
    @IsString()
    @MaxLength(64)
    name?: string;

    @IsOptional()
    @IsString()
    @MaxLength(16)
    color?: string;

    @IsOptional()
    @IsString()
    @MaxLength(256)
    description?: string;

    @IsOptional()
    @IsInt()
    @Min(0)
    sortOrder?: number;
}

/**
 * 创建标签分组 DTO。
 */
export class CreateTagGroupDto {
    @IsString()
    @MaxLength(64)
    name: string;

    @IsString()
    @MaxLength(64)
    code: string;

    @IsOptional()
    @IsString()
    @MaxLength(256)
    description?: string;

    @IsOptional()
    @IsInt()
    @Min(0)
    sortOrder?: number;
}

/**
 * 更新标签分组 DTO。
 */
export class UpdateTagGroupDto {
    @IsOptional()
    @IsString()
    @MaxLength(64)
    name?: string;

    @IsOptional()
    @IsString()
    @MaxLength(256)
    description?: string;

    @IsOptional()
    @IsInt()
    @Min(0)
    sortOrder?: number;
}

/**
 * 创建标签规则 DTO。
 */
export class CreateTagRuleDto {
    @IsString()
    @MaxLength(128)
    name: string;

    @IsOptional()
    @IsString()
    @MaxLength(256)
    description?: string;

    @IsEnum(TagRuleTriggerEnum)
    triggerType: 'behavior' | 'schedule' | 'event';

    @IsArray()
    conditions: Array<{
        field: string;
        op: 'eq' | 'neq' | 'gt' | 'lt' | 'gte' | 'lte' | 'in' | 'contains';
        value: string | number | boolean | Array<string | number>;
    }>;

    @IsArray()
    targetTagIds: string[];

    @IsOptional()
    @IsString()
    cronExpr?: string;
}

/**
 * 更新标签规则 DTO。
 */
export class UpdateTagRuleDto {
    @IsOptional()
    @IsString()
    @MaxLength(128)
    name?: string;

    @IsOptional()
    @IsString()
    @MaxLength(256)
    description?: string;

    @IsOptional()
    @IsArray()
    conditions?: Array<{
        field: string;
        op: 'eq' | 'neq' | 'gt' | 'lt' | 'gte' | 'lte' | 'in' | 'contains';
        value: string | number | boolean | Array<string | number>;
    }>;

    @IsOptional()
    @IsArray()
    targetTagIds?: string[];

    @IsOptional()
    @IsString()
    cronExpr?: string;

    @IsOptional()
    @IsEnum(TagRuleStatusEnum)
    status?: 'active' | 'inactive';
}

/**
 * 批量打标签 DTO。
 */
export class BatchTagContactsDto {
    @IsArray()
    contactIds: string[];

    @IsArray()
    tagIds: string[];

    @IsOptional()
    @IsString()
    groupId?: string;
}

/**
 * 客户档案更新 DTO。
 */
export class UpdateCustomerProfileDto {
    @IsOptional()
    @IsInt()
    @Min(0)
    score?: number;

    @IsOptional()
    @IsString()
    @MaxLength(8)
    rfmScore?: string;

    @IsOptional()
    @IsString()
    @MaxLength(32)
    tier?: string;

    @IsOptional()
    profile?: Record<string, unknown>;
}
