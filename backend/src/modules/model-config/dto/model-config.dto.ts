/**
 * 模型配置中心 DTO 定义
 *
 * 设计意图：
 *   将所有 DTO 集中到一个文件，减少文件数量同时保持类型安全。
 *   使用 class-validator 装饰器实现输入校验。
 *
 * 信息时效：截至 2026-07-15
 */
import {
  IsString,
  IsOptional,
  IsNumber,
  IsBoolean,
  IsArray,
  IsEnum,
  IsNotEmpty,
  Min,
  Max,
  IsDateString,
} from 'class-validator';

/** 模型类别枚举 */
export enum ModelCategoryEnum {
  LLM = 'llm',
  VISION = 'vision',
  IMAGE = 'image',
  VIDEO = 'video',
  TTS = 'tts',
  ASR = 'asr',
}

/** 优先级策略枚举 */
export enum PriorityStrategyEnum {
  LOW_COST = 'low-cost',
  HIGH_QUALITY = 'high-quality',
  BALANCED = 'balanced',
}

/** 配额周期枚举 */
export enum QuotaPeriodEnum {
  MONTHLY = 'monthly',
  DAILY = 'daily',
}

/** 创建模型提供商配置 */
export class CreateModelProviderDto {
  @IsString() @IsNotEmpty()
  providerKey: string;

  @IsString() @IsNotEmpty()
  vendor: string;

  @IsString() @IsNotEmpty()
  modelId: string;

  @IsString() @IsNotEmpty()
  displayName: string;

  @IsEnum(ModelCategoryEnum)
  category: string;

  @IsString() @IsOptional()
  baseUrl?: string;

  @IsString() @IsOptional()
  apiKeyId?: string;

  @IsString() @IsOptional()
  customApiKey?: string;

  @IsString() @IsOptional()
  apiSecret?: string;

  @IsOptional()
  parameters?: Record<string, number>;

  @IsEnum(PriorityStrategyEnum) @IsOptional()
  priorityStrategy?: string;

  @IsArray() @IsOptional()
  taskTypes?: string[];

  @IsNumber() @IsOptional()
  sortOrder?: number;

  @IsBoolean() @IsOptional()
  isActive?: boolean;

  @IsBoolean() @IsOptional()
  isDefault?: boolean;

  @IsString() @IsOptional()
  modelVersion?: string;

  @IsNumber() @Min(1) @IsOptional()
  contextWindow?: number;

  @IsNumber() @Min(0) @IsOptional()
  pricePer1kInput?: number;

  @IsNumber() @Min(0) @IsOptional()
  pricePer1kOutput?: number;

  @IsNumber() @Min(1) @IsOptional()
  rateLimitRpm?: number;

  @IsString() @IsOptional()
  docUrl?: string;
}

/** 更新模型提供商配置（所有字段可选） */
export class UpdateModelProviderDto {
  @IsString() @IsOptional()
  vendor?: string;

  @IsString() @IsOptional()
  modelId?: string;

  @IsString() @IsOptional()
  displayName?: string;

  @IsEnum(ModelCategoryEnum) @IsOptional()
  category?: string;

  @IsString() @IsOptional()
  baseUrl?: string;

  @IsString() @IsOptional()
  apiKeyId?: string;

  @IsString() @IsOptional()
  customApiKey?: string;

  @IsString() @IsOptional()
  apiSecret?: string;

  @IsOptional()
  parameters?: Record<string, number>;

  @IsEnum(PriorityStrategyEnum) @IsOptional()
  priorityStrategy?: string;

  @IsArray() @IsOptional()
  taskTypes?: string[];

  @IsNumber() @IsOptional()
  sortOrder?: number;

  @IsBoolean() @IsOptional()
  isActive?: boolean;

  @IsBoolean() @IsOptional()
  isDefault?: boolean;

  @IsString() @IsOptional()
  modelVersion?: string;

  @IsNumber() @Min(1) @IsOptional()
  contextWindow?: number;

  @IsNumber() @Min(0) @IsOptional()
  pricePer1kInput?: number;

  @IsNumber() @Min(0) @IsOptional()
  pricePer1kOutput?: number;

  @IsNumber() @Min(1) @IsOptional()
  rateLimitRpm?: number;
}

/** 更新路由策略 */
export class UpdateRouteRuleDto {
  @IsString() @IsNotEmpty()
  providerKey: string;

  @IsEnum(PriorityStrategyEnum) @IsOptional()
  priorityStrategy?: string;

  @IsArray() @IsOptional()
  taskTypes?: string[];

  @IsNumber() @IsOptional()
  sortOrder?: number;

  @IsBoolean() @IsOptional()
  isActive?: boolean;

  @IsBoolean() @IsOptional()
  isDefault?: boolean;
}

/** 创建配额 */
export class CreateQuotaDto {
  @IsString() @IsNotEmpty()
  providerKey: string;

  @IsString() @IsOptional()
  model?: string;

  @IsString() @IsOptional()
  userId?: string;

  @IsEnum(QuotaPeriodEnum) @IsOptional()
  periodType?: string;

  @IsNumber() @Min(1)
  quotaLimit: number;

  @IsString() @IsOptional()
  quotaUnit?: string;

  @IsBoolean() @IsOptional()
  stopOnExceed?: boolean;

  @IsBoolean() @IsOptional()
  remindOnExceed?: boolean;

  @IsNumber() @Min(0) @Max(100) @IsOptional()
  remindThreshold?: number;
}

/** 更新配额 */
export class UpdateQuotaDto {
  @IsNumber() @Min(1) @IsOptional()
  quotaLimit?: number;

  @IsNumber() @Min(0) @IsOptional()
  usedAmount?: number;

  @IsBoolean() @IsOptional()
  stopOnExceed?: boolean;

  @IsBoolean() @IsOptional()
  remindOnExceed?: boolean;

  @IsNumber() @Min(0) @Max(100) @IsOptional()
  remindThreshold?: number;
}

/** 模型测试请求 */
export class ModelTestDto {
  @IsString() @IsNotEmpty()
  providerKey: string;

  @IsString() @IsNotEmpty()
  prompt: string;

  @IsNumber() @IsOptional()
  temperature?: number;

  @IsNumber() @IsOptional()
  maxTokens?: number;

  @IsNumber() @IsOptional()
  topP?: number;

  @IsString() @IsOptional()
  systemPrompt?: string;
}

/** 日期范围查询 */
export class DateRangeQuery {
  @IsDateString() @IsOptional()
  startDate?: string;

  @IsDateString() @IsOptional()
  endDate?: string;

  @IsString() @IsOptional()
  provider?: string;

  @IsString() @IsOptional()
  model?: string;

  @IsString() @IsOptional()
  taskType?: string;

  @IsString() @IsOptional()
  userId?: string;

  @IsNumber() @IsOptional()
  page?: number;

  @IsNumber() @IsOptional()
  limit?: number;
}

/** 更新故障切换配置 */
export class UpdateFailoverConfigDto {
  @IsString() @IsNotEmpty()
  providerKey: string;

  @IsBoolean() @IsOptional()
  enabled?: boolean;

  @IsNumber() @Min(1) @IsOptional()
  failureThreshold?: number;

  @IsNumber() @Min(1000) @IsOptional()
  cooldownPeriod?: number;
}

/**
 * 测试未入库 Provider 连接的 DTO
 *
 * 设计意图：
 *   供"新增 Provider"流程中的"连接测试"按钮使用。
 *   用户在表单中填写 baseUrl + apiKey + modelName 后，
 *   先调用本接口验证可用性，测试通过后才正式入库。
 *   避免无效配置污染数据库。
 *
 * 信息时效：截至 2026-07-15
 */
export class TestConnectionByConfigDto {
  @IsString() @IsNotEmpty()
  baseUrl: string;

  @IsString() @IsNotEmpty()
  apiKey: string;

  @IsString() @IsNotEmpty()
  modelName: string;
}
