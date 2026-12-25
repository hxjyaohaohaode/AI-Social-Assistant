import { IsString, IsOptional, IsBoolean, IsDateString } from 'class-validator';

/**
 * 校准任务请求 DTO。
 *
 * 用于触发 OAuth vs Cookie 数据校准。
 * 不传 publishRecordId 时，校准所有需要校准的记录（高频 24h 内 + 低频每日）。
 *
 * 信息时效: 截至 2026-07-27
 */
export class CalibrateTaskDto {
  @IsOptional()
  @IsString()
  publishRecordId?: string;

  @IsOptional()
  @IsString()
  platform?: 'douyin' | 'xiaohongshu' | 'wechat_channel';

  @IsOptional()
  @IsString()
  account?: string;

  @IsOptional()
  @IsBoolean()
  /** 是否强制校准（忽略缓存与频率限制） */
  force?: boolean;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;
}
