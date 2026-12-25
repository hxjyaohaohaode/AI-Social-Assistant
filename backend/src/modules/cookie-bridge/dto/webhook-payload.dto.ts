import { IsString, IsNumber, IsOptional, IsDateString, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

/**
 * Webhook 回调载荷 DTO。
 *
 * 用于 POST /internal/cookie-bridge/webhook 接口。
 * Python 子系统在任务完成后主动调用此接口通知 NestJS。
 *
 * 签名验证由 WebhookSignerService 在 controller 层完成，DTO 仅做格式校验。
 *
 * 信息时效: 截至 2026-07-27
 */
export class WebhookPayloadDto {
  @IsString()
  eventType: string;

  @IsString()
  severity: 'info' | 'warning' | 'error' | 'critical';

  @IsOptional()
  @IsString()
  taskId?: string | null;

  @IsString()
  platform: 'douyin' | 'xiaohongshu' | 'wechat_channel';

  @IsOptional()
  @IsString()
  account?: string | null;

  @IsString()
  title: string;

  @IsString()
  detail: string;

  @IsOptional()
  data?: Record<string, unknown>;

  @IsDateString()
  occurredAt: string;

  @IsNumber()
  timestamp: number;

  @IsString()
  nonce: string;

  @IsString()
  signature: string;
}

/**
 * Webhook 签名头。
 *
 * Python 子系统通过 HTTP Header 传递签名信息，与 body 中的 timestamp/nonce/signature 互为冗余。
 * 任一字段缺失或校验失败，均视为非法请求。
 */
export class WebhookHeaders {
  @IsString()
  'x-cookie-signature': string;

  @IsString()
  'x-cookie-timestamp': string;

  @IsString()
  'x-cookie-nonce': string;
}
