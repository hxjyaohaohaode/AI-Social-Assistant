import { IsString, IsOptional, IsArray, IsDateString, IsInt, Min, Max } from 'class-validator';

/**
 * 爬取任务请求 DTO。
 *
 * 支持 4 种爬取类型：
 *   - search: 关键词搜索
 *   - detail: 视频详情
 *   - creator: 创作者主页
 *   - comments: 视频评论
 *
 * 信息时效: 截至 2026-07-27
 */
export class CrawlTaskDto {
  @IsString()
  platform: 'douyin' | 'xiaohongshu' | 'wechat_channel';

  @IsString()
  crawlType: 'search' | 'detail' | 'creator' | 'comments';

  @IsOptional()
  @IsString()
  account?: string;

  @IsOptional()
  @IsString()
  keyword?: string;

  @IsOptional()
  @IsString()
  contentUrl?: string;

  @IsOptional()
  @IsString()
  creatorId?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  offset?: number;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  filters?: string[];
}
