import { IsString, IsNumber, IsOptional, IsBoolean, IsEnum, IsInt, Min, IsNotEmpty } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AlertMetric, AlertOperator } from './analytics-alert-rule.entity';

export class CreateAlertRuleDto {
  @ApiProperty({ description: '规则名称' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiProperty({ description: '监控指标', enum: ['engagement_rate', 'views', 'likes', 'comments', 'shares', 'conversion_rate', 'roi', 'follower_count'] })
  @IsEnum(['engagement_rate', 'views', 'likes', 'comments', 'shares', 'conversion_rate', 'roi', 'follower_count'])
  metric: AlertMetric;

  @ApiProperty({ description: '比较运算符', enum: ['gt', 'lt', 'gte', 'lte', 'drop', 'spike'] })
  @IsEnum(['gt', 'lt', 'gte', 'lte', 'drop', 'spike'])
  operator: AlertOperator;

  @ApiProperty({ description: '阈值' })
  @IsNumber()
  threshold: number;

  @ApiPropertyOptional({ description: '对比时间窗口（小时）' })
  @IsInt()
  @Min(1)
  @IsOptional()
  windowHours?: number;

  @ApiPropertyOptional({ description: '目标平台（空表示全部）' })
  @IsString()
  @IsOptional()
  platform?: string;

  @ApiPropertyOptional({ description: '严重级别', enum: ['info', 'warning', 'critical'] })
  @IsEnum(['info', 'warning', 'critical'])
  @IsOptional()
  severity?: 'info' | 'warning' | 'critical';

  @ApiPropertyOptional({ description: '冷却时间（分钟）' })
  @IsInt()
  @Min(1)
  @IsOptional()
  cooldownMinutes?: number;
}

export class UpdateAlertRuleDto {
  @ApiPropertyOptional({ description: '规则名称' })
  @IsString()
  @IsOptional()
  name?: string;

  @ApiPropertyOptional({ description: '阈值' })
  @IsNumber()
  @IsOptional()
  threshold?: number;

  @ApiPropertyOptional({ description: '是否启用' })
  @IsBoolean()
  @IsOptional()
  isEnabled?: boolean;

  @ApiPropertyOptional({ description: '严重级别', enum: ['info', 'warning', 'critical'] })
  @IsEnum(['info', 'warning', 'critical'])
  @IsOptional()
  severity?: 'info' | 'warning' | 'critical';

  @ApiPropertyOptional({ description: '冷却时间（分钟）' })
  @IsInt()
  @Min(1)
  @IsOptional()
  cooldownMinutes?: number;
}

export class TriggerSyncDto {
  @ApiPropertyOptional({ description: '目标平台（空表示全部）' })
  @IsString()
  @IsOptional()
  platform?: string;

  @ApiPropertyOptional({ description: '触发类型', enum: ['scheduled', 'triggered', 'event'] })
  @IsEnum(['scheduled', 'triggered', 'event'])
  @IsOptional()
  triggerType?: 'scheduled' | 'triggered' | 'event';
}
