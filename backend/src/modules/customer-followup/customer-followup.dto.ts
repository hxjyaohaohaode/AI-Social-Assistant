import {
    IsString,
    IsOptional,
    IsEnum,
    IsNotEmpty,
    IsDateString,
    IsUUID,
    IsArray,
    MaxLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
    FollowupPriority,
    FollowupStatus,
} from './entities/followup-task.entity';
import {
    CommunicationChannel,
    CommunicationDirection,
} from './entities/communication-record.entity';

/** 任务查询筛选排序字段 */
export type TaskSortField = 'dueDate' | 'priority' | 'createdAt';

export class CreateFollowupTaskDto {
    @ApiPropertyOptional({ description: '关联线索 ID' })
    @IsString()
    @IsOptional()
    leadId?: string;

    @ApiPropertyOptional({ description: '关联客户 ID' })
    @IsString()
    @IsOptional()
    customerId?: string;

    @ApiProperty({ description: '任务标题', maxLength: 200 })
    @IsString()
    @IsNotEmpty()
    @MaxLength(200)
    title: string;

    @ApiPropertyOptional({ description: '任务描述' })
    @IsString()
    @IsOptional()
    description?: string;

    @ApiPropertyOptional({ description: '计划完成时间（ISO 8601）' })
    @IsDateString()
    @IsOptional()
    dueDate?: string;

    @ApiPropertyOptional({
        description: '优先级',
        enum: ['low', 'medium', 'high', 'urgent'],
    })
    @IsEnum(['low', 'medium', 'high', 'urgent'])
    @IsOptional()
    priority?: FollowupPriority;

    @ApiPropertyOptional({ description: '分配给的团队成员 ID' })
    @IsString()
    @IsOptional()
    assignedTo?: string;
}

export class UpdateFollowupTaskDto {
    @ApiPropertyOptional({ description: '任务标题' })
    @IsString()
    @IsOptional()
    @MaxLength(200)
    title?: string;

    @ApiPropertyOptional({ description: '任务描述' })
    @IsString()
    @IsOptional()
    description?: string;

    @ApiPropertyOptional({ description: '计划完成时间（ISO 8601）' })
    @IsDateString()
    @IsOptional()
    dueDate?: string;

    @ApiPropertyOptional({ description: '优先级' })
    @IsEnum(['low', 'medium', 'high', 'urgent'])
    @IsOptional()
    priority?: FollowupPriority;

    @ApiPropertyOptional({ description: '任务状态' })
    @IsEnum(['pending', 'in_progress', 'completed', 'cancelled'])
    @IsOptional()
    status?: FollowupStatus;

    @ApiPropertyOptional({ description: '分配给的团队成员 ID' })
    @IsString()
    @IsOptional()
    assignedTo?: string;

    @ApiPropertyOptional({ description: '实际使用的话术' })
    @IsString()
    @IsOptional()
    actualScript?: string;

    @ApiPropertyOptional({ description: '跟进备注' })
    @IsString()
    @IsOptional()
    notes?: string;
}

export class GenerateScriptDto {
    @ApiPropertyOptional({ description: '任务 ID（二选一）' })
    @IsUUID()
    @IsOptional()
    taskId?: string;

    @ApiPropertyOptional({ description: '客户 ID（二选一）' })
    @IsUUID()
    @IsOptional()
    customerId?: string;

    @ApiPropertyOptional({ description: '话术风格：professional / friendly / concise / persuasive' })
    @IsString()
    @IsOptional()
    style?: string;

    @ApiPropertyOptional({ description: '沟通渠道' })
    @IsEnum(['private_message', 'phone', 'email', 'wechat', 'other'])
    @IsOptional()
    channel?: CommunicationChannel;

    @ApiPropertyOptional({ description: '上下文补充说明' })
    @IsString()
    @IsOptional()
    context?: string;
}

export class CreateCustomerDto {
    @ApiPropertyOptional({ description: '关联线索 ID' })
    @IsString()
    @IsOptional()
    leadId?: string;

    @ApiProperty({ description: '客户名称' })
    @IsString()
    @IsNotEmpty()
    @MaxLength(128)
    name: string;

    @ApiPropertyOptional({ description: '联系方式（JSON 字符串）' })
    @IsString()
    @IsOptional()
    contactInfo?: string;

    @ApiProperty({ description: '来源平台' })
    @IsString()
    @IsNotEmpty()
    platform: string;

    @ApiPropertyOptional({ description: '客户来源' })
    @IsString()
    @IsOptional()
    source?: string;

    @ApiPropertyOptional({ description: '客户标签', type: [String] })
    @IsArray()
    @IsString({ each: true })
    @IsOptional()
    tags?: string[];
}

export class AddCommunicationDto {
    @ApiPropertyOptional({ description: '关联任务 ID' })
    @IsString()
    @IsOptional()
    taskId?: string;

    @ApiPropertyOptional({ description: '沟通渠道' })
    @IsEnum(['private_message', 'phone', 'email', 'wechat', 'other'])
    @IsOptional()
    channel?: CommunicationChannel;

    @ApiProperty({ description: '沟通内容' })
    @IsString()
    @IsNotEmpty()
    content: string;

    @ApiPropertyOptional({ description: '沟通方向' })
    @IsEnum(['inbound', 'outbound'])
    @IsOptional()
    direction?: CommunicationDirection;

    @ApiPropertyOptional({ description: '是否 AI 生成', default: false })
    @IsOptional()
    aiGenerated?: boolean;
}

export class TrackConversionDto {
    @ApiProperty({ description: '转化阶段' })
    @IsEnum(['contacted', 'interested', 'converted', 'churned'])
    stage: 'contacted' | 'interested' | 'converted' | 'churned';

    @ApiPropertyOptional({ description: '转化金额（元）' })
    @IsString()
    @IsOptional()
    amount?: string;

    @ApiPropertyOptional({ description: '转化备注' })
    @IsString()
    @IsOptional()
    note?: string;
}
