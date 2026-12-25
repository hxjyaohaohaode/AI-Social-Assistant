import { IsString, IsOptional, IsArray, IsDateString, IsIn } from 'class-validator';

/**
 * 发布任务请求 DTO。
 *
 * 用于 POST /cookie-bridge/publish 接口（前端手动触发）
 * 或内部 TaskDispatcherService.dispatchPublishTask() 调用。
 *
 * 信息时效: 截至 2026-07-27
 */
export class PublishTaskDto {
  @IsString()
  platform: 'douyin' | 'xiaohongshu' | 'wechat_channel';

  @IsString()
  account: string;

  @IsString()
  videoPath: string;

  @IsString()
  title: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @IsOptional()
  @IsDateString()
  scheduledAt?: string;

  @IsOptional()
  @IsString()
  groupId?: string;

  @IsOptional()
  @IsString()
  contentId?: string;

  @IsOptional()
  @IsIn(['oauth', 'cookie', 'cookie_only'])
  forceSource?: 'oauth' | 'cookie' | 'cookie_only';
}
