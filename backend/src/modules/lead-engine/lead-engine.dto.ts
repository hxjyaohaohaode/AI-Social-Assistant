import { IsString, IsOptional, IsNumber, Min, Max, IsArray, IsInt, IsBoolean, IsNotEmpty } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CaptureLeadDto {
  @IsString()
  source: string;

  @IsString()
  platform: string;

  @IsString()
  @IsOptional()
  contactInfo?: string;

  @IsString()
  content: string;
}

export class ScoreLeadDto {
  @IsString()
  leadId: string;
}

export class AssignLeadDto {
  @IsString()
  leadId: string;

  @IsString()
  assignedTo: string;
}

export class QueryLeadsDto {
  @IsString()
  @IsOptional()
  status?: string;

  @IsString()
  @IsOptional()
  intent?: string;

  @IsString()
  @IsOptional()
  platform?: string;

  @IsNumber()
  @Min(0)
  @Max(100)
  @IsOptional()
  scoreMin?: number;

  @IsNumber()
  @Min(0)
  @Max(100)
  @IsOptional()
  scoreMax?: number;

  @IsNumber()
  @Min(1)
  @IsOptional()
  page?: number;

  @IsNumber()
  @Min(1)
  @Max(100)
  @IsOptional()
  pageSize?: number;
}

/** 私信线索捕获 DTO */
export class CaptureFromDmDto {
  @ApiProperty({ description: '平台' })
  @IsString()
  @IsNotEmpty()
  platform: string;

  @ApiProperty({ description: '发送者平台用户 ID' })
  @IsString()
  @IsNotEmpty()
  senderId: string;

  @ApiProperty({ description: '发送者昵称' })
  @IsString()
  @IsOptional()
  senderName?: string;

  @ApiProperty({ description: '私信内容' })
  @IsString()
  @IsNotEmpty()
  message: string;

  @ApiPropertyOptional({ description: '关联内容 ID' })
  @IsString()
  @IsOptional()
  contentId?: string;
}

/** 表单线索捕获 DTO */
export class CaptureFromFormDto {
  @ApiProperty({ description: '表单来源（落地页/小程序/H5等）' })
  @IsString()
  @IsNotEmpty()
  formSource: string;

  @ApiProperty({ description: '平台' })
  @IsString()
  @IsNotEmpty()
  platform: string;

  @ApiProperty({ description: '用户姓名' })
  @IsString()
  @IsOptional()
  name?: string;

  @ApiProperty({ description: '联系电话' })
  @IsString()
  @IsOptional()
  phone?: string;

  @ApiProperty({ description: '留言内容' })
  @IsString()
  @IsNotEmpty()
  message: string;

  @ApiPropertyOptional({ description: '附加字段（JSON）' })
  @IsOptional()
  extraFields?: Record<string, unknown>;
}

/** 批量私信线索捕获 DTO */
export class BatchCaptureDmDto {
  @ApiProperty({ description: '私信列表', type: [CaptureFromDmDto] })
  @IsArray()
  messages: CaptureFromDmDto[];
}

/** 自动转化配置 DTO */
export class AutoConversionConfigDto {
  @ApiProperty({ description: '自动分配的负责人 ID' })
  @IsString()
  @IsNotEmpty()
  defaultAssignee: string;

  @ApiPropertyOptional({ description: '高分阈值（默认 70）' })
  @IsInt()
  @Min(0)
  @Max(100)
  @IsOptional()
  scoreThreshold?: number;

  @ApiPropertyOptional({ description: '跟进渠道', enum: ['private_message', 'phone', 'email', 'wechat', 'other'] })
  @IsString()
  @IsOptional()
  followUpChannel?: 'private_message' | 'phone' | 'email' | 'wechat' | 'other';

  @ApiPropertyOptional({ description: '优先级', enum: ['low', 'medium', 'high', 'urgent'] })
  @IsString()
  @IsOptional()
  priority?: 'low' | 'medium' | 'high' | 'urgent';

  @ApiPropertyOptional({ description: '是否发送通知' })
  @IsBoolean()
  @IsOptional()
  notify?: boolean;
}
