/**
 * 竞品监测模块 DTO 定义。
 *
 * 设计意图：
 *   1. 输入校验集中在 DTO，配合全局 ValidationPipe 自动校验
 *   2. 所有字段显式标注类型，零 any
 *
 * 信息时效：截至 2026-07-18
 */
import {
  IsString,
  IsOptional,
  IsNumber,
  IsNotEmpty,
  IsEnum,
  IsIn,
  Min,
  Max,
} from 'class-validator';

export class AddCompetitorDto {
  @IsEnum(['douyin', 'xiaohongshu'] as const)
  platform: 'douyin' | 'xiaohongshu';

  @IsString() @IsNotEmpty()
  accountId: string;

  @IsString() @IsOptional()
  nickname?: string;

  @IsString() @IsOptional()
  avatar?: string;
}

export class ListCompetitorsQueryDto {
  @IsNumber() @Min(1) @IsOptional()
  page?: number;

  @IsNumber() @Min(1) @Max(100) @IsOptional()
  pageSize?: number;

  @IsEnum(['douyin', 'xiaohongshu'] as const) @IsOptional()
  platform?: 'douyin' | 'xiaohongshu';

  @IsEnum(['active', 'paused', 'invalid'] as const) @IsOptional()
  status?: 'active' | 'paused' | 'invalid';

  @IsString() @IsOptional()
  keyword?: string;
}

export class GenerateAnalysisDto {
  @IsEnum(['content_stats', 'strategy_reverse', 'trend'] as const)
  type: 'content_stats' | 'strategy_reverse' | 'trend';
}

export class ListAlertsQueryDto {
  @IsNumber() @Min(1) @IsOptional()
  page?: number;

  @IsNumber() @Min(1) @Max(100) @IsOptional()
  pageSize?: number;

  @IsEnum(['negative_sentiment', 'mention_spike', 'keyword_match'] as const) @IsOptional()
  alertType?: 'negative_sentiment' | 'mention_spike' | 'keyword_match';

  @IsEnum(['low', 'medium', 'high'] as const) @IsOptional()
  severity?: 'low' | 'medium' | 'high';

  @IsEnum(['unread', 'handled', 'ignored'] as const) @IsOptional()
  status?: 'unread' | 'handled' | 'ignored';

  @IsString() @IsOptional()
  platform?: string;
}

export class HandleAlertDto {
  @IsIn(['handled', 'ignored'])
  action: 'handled' | 'ignored';
}

export class MonitorSentimentDto {
  @IsString() @IsNotEmpty()
  keyword: string;

  @IsEnum(['douyin', 'xiaohongshu'] as const)
  platform: 'douyin' | 'xiaohongshu';
}
