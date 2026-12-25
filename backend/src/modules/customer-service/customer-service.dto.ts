import {
    IsString,
    IsOptional,
    IsEnum,
    IsNotEmpty,
    IsBoolean,
    IsInt,
    Min,
    Max,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MessageType, MessageDirection } from './entities/message.entity';

export class SendMessageDto {
    @ApiProperty({ description: '消息内容' })
    @IsString()
    @IsNotEmpty()
    content: string;

    @ApiPropertyOptional({ description: '消息类型', enum: ['text', 'image', 'video', 'audio', 'file'] })
    @IsEnum(['text', 'image', 'video', 'audio', 'file'])
    @IsOptional()
    messageType?: MessageType;

    @ApiPropertyOptional({ description: '是否由人工客服发送（默认 false，即 AI 发送）' })
    @IsBoolean()
    @IsOptional()
    agentHandled?: boolean;
}

export class WebhookMessageDto {
    @ApiProperty({ description: '平台侧用户 ID' })
    @IsString()
    @IsNotEmpty()
    sourceUserId: string;

    @ApiPropertyOptional({ description: '平台侧用户昵称' })
    @IsString()
    @IsOptional()
    sourceUserName?: string;

    @ApiProperty({ description: '消息内容' })
    @IsString()
    @IsNotEmpty()
    content: string;

    @ApiPropertyOptional({ description: '消息类型', default: 'text' })
    @IsEnum(['text', 'image', 'video', 'audio', 'file'])
    @IsOptional()
    messageType?: MessageType;

    @ApiPropertyOptional({ description: '平台侧消息 ID（用于幂等去重）' })
    @IsString()
    @IsOptional()
    externalMessageId?: string;
}

export class PaginationDto {
    @ApiPropertyOptional({ description: '页码', default: 1 })
    @IsInt()
    @Min(1)
    @IsOptional()
    page?: number;

    @ApiPropertyOptional({ description: '每页大小', default: 50 })
    @IsInt()
    @Min(1)
    @Max(200)
    @IsOptional()
    pageSize?: number;
}

export class SessionFilterDto {
    @ApiPropertyOptional({ description: '平台' })
    @IsString()
    @IsOptional()
    platform?: string;

    @ApiPropertyOptional({ description: '会话状态', enum: ['active', 'waiting', 'agent', 'closed'] })
    @IsEnum(['active', 'waiting', 'agent', 'closed'])
    @IsOptional()
    status?: string;

    @ApiPropertyOptional({ description: '搜索关键词（用户名/ID）' })
    @IsString()
    @IsOptional()
    keyword?: string;
}

export type MessageDirectionParam = MessageDirection;
