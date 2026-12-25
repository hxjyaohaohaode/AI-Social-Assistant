import {
    IsString,
    IsOptional,
    IsEnum,
    IsNotEmpty,
    IsNumber,
    IsDateString,
    Min,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
    ConversionEventType,
    ConversionSource,
} from '../entities/conversion-event.entity';

/**
 * 创建转化事件 DTO
 *
 * 设计意图：
 *   1. customerId 必填，确保事件归属到客户
 *   2. occurredAt 可空，缺省取当前时间（支持历史事件回补）
 *   3. amount 默认 0，允许负数（退款场景）
 */
export class CreateConversionEventDto {
    @ApiProperty({ description: '客户 ID' })
    @IsString()
    @IsNotEmpty()
    customerId: string;

    @ApiPropertyOptional({ description: '关联线索 ID' })
    @IsString()
    @IsOptional()
    leadId?: string;

    @ApiPropertyOptional({ description: '关联跟进任务 ID' })
    @IsString()
    @IsOptional()
    taskId?: string;

    @ApiPropertyOptional({ description: '内容来源归因（作品/内容 ID），缺省从线索 contentId 透传' })
    @IsString()
    @IsOptional()
    contentId?: string;

    @ApiProperty({
        description: '事件类型',
        enum: ['order', 'payment', 'repurchase', 'refund', 'churn'],
    })
    @IsEnum(['order', 'payment', 'repurchase', 'refund', 'churn'])
    eventType: ConversionEventType;

    @ApiPropertyOptional({
        description: '来源渠道',
        enum: ['douyin', 'xiaohongshu', 'wechat_channel', 'offline', 'other'],
        default: 'other',
    })
    @IsEnum(['douyin', 'xiaohongshu', 'wechat_channel', 'offline', 'other'])
    @IsOptional()
    source?: ConversionSource;

    @ApiPropertyOptional({ description: '转化金额（元）', default: 0 })
    @IsNumber()
    @Min(0)
    @IsOptional()
    amount?: number;

    @ApiPropertyOptional({ description: '币种', default: 'CNY' })
    @IsString()
    @IsOptional()
    currency?: string;

    @ApiPropertyOptional({ description: '商品 SKU' })
    @IsString()
    @IsOptional()
    productSku?: string;

    @ApiPropertyOptional({ description: '订单号' })
    @IsString()
    @IsOptional()
    orderNo?: string;

    @ApiPropertyOptional({ description: '事件备注' })
    @IsString()
    @IsOptional()
    note?: string;

    @ApiPropertyOptional({ description: '事件发生时间（ISO 8601），缺省取当前时间' })
    @IsDateString()
    @IsOptional()
    occurredAt?: string;
}

/**
 * 查询转化事件 DTO
 */
export class QueryConversionEventsDto {
    @ApiPropertyOptional({ description: '客户 ID' })
    @IsString()
    @IsOptional()
    customerId?: string;

    @ApiPropertyOptional({ description: '线索 ID' })
    @IsString()
    @IsOptional()
    leadId?: string;

    @ApiPropertyOptional({
        description: '事件类型',
        enum: ['order', 'payment', 'repurchase', 'refund', 'churn'],
    })
    @IsEnum(['order', 'payment', 'repurchase', 'refund', 'churn'])
    @IsOptional()
    eventType?: ConversionEventType;

    @ApiPropertyOptional({ description: '起始时间（ISO 8601）' })
    @IsDateString()
    @IsOptional()
    startDate?: string;

    @ApiPropertyOptional({ description: '截止时间（ISO 8601）' })
    @IsDateString()
    @IsOptional()
    endDate?: string;

    @ApiPropertyOptional({ description: '页码', default: 1 })
    @IsNumber()
    @Min(1)
    @IsOptional()
    page?: number;

    @ApiPropertyOptional({ description: '每页大小', default: 50 })
    @IsNumber()
    @Min(1)
    @IsOptional()
    pageSize?: number;
}

/**
 * 复购提醒查询 DTO
 */
export class QueryRepurchaseReminderDto {
    @ApiPropertyOptional({ description: '复购周期阈值（天），默认 30', default: 30 })
    @IsNumber()
    @Min(1)
    @IsOptional()
    cycleDays?: number;
}
