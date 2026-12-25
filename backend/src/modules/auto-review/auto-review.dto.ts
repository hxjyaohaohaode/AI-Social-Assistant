import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsString, IsNumber, IsBoolean, IsOptional, IsIn, Min, Max } from 'class-validator';

/**
 * 自动审片请求 DTO（Task 26）
 *
 * 设计意图：
 * - assetId 关联素材库
 * - platform 指定目标平台（douyin/xiaohongshu/wechat_channel/bilibili）
 * - meta 为素材元数据，由调用方通过 ffprobe 等方式预采集
 */
export class ReviewRequestDto {
    @ApiProperty({ description: '素材 ID' })
    @IsString()
    assetId: string;

    @ApiProperty({ description: '目标平台', enum: ['douyin', 'xiaohongshu', 'wechat_channel', 'bilibili'] })
    @IsString()
    @IsIn(['douyin', 'xiaohongshu', 'wechat_channel', 'bilibili'])
    platform: string;

    @ApiProperty({ description: '内容类型', enum: ['video', 'image'] })
    @IsIn(['video', 'image'])
    contentType: 'video' | 'image';

    @ApiProperty({ description: '时长（秒）', required: false })
    @IsOptional()
    @IsNumber()
    @Min(0)
    durationSec?: number;

    @ApiProperty({ description: '宽度（像素）', required: false })
    @IsOptional()
    @IsNumber()
    @Min(0)
    width?: number;

    @ApiProperty({ description: '高度（像素）', required: false })
    @IsOptional()
    @IsNumber()
    @Min(0)
    height?: number;

    @ApiProperty({ description: '文件格式', required: false })
    @IsOptional()
    @IsString()
    format?: string;

    @ApiProperty({ description: '是否有音轨', required: false })
    @IsOptional()
    @IsBoolean()
    hasAudio?: boolean;

    @ApiProperty({ description: '是否有字幕', required: false })
    @IsOptional()
    @IsBoolean()
    hasSubtitle?: boolean;

    @ApiProperty({ description: '音量（dB）', required: false })
    @IsOptional()
    @IsNumber()
    audioLevelDb?: number;

    @ApiProperty({ description: '背景噪声（dB）', required: false })
    @IsOptional()
    @IsNumber()
    audioNoiseLevelDb?: number;

    @ApiProperty({ description: '字幕文本', required: false })
    @IsOptional()
    @IsString()
    subtitleText?: string;

    @ApiProperty({ description: '水印数量', required: false })
    @IsOptional()
    @IsNumber()
    watermarkCount?: number;

    @ApiProperty({ description: '敏感画面帧数', required: false })
    @IsOptional()
    @IsNumber()
    sensitiveFrameCount?: number;
}

/**
 * 审片报告响应 DTO
 */
export class ReviewReportResponseDto {
    @ApiProperty()
    id: string;

    @ApiProperty()
    assetId: string;

    @ApiProperty()
    contentType: 'video' | 'image';

    @ApiProperty({ description: '总分 0-100' })
    overallScore: number;

    @ApiProperty()
    platform: string;

    @ApiProperty({
        description: '五维度评分',
        type: 'array',
        example: [{
            name: '屏幕合规',
            score: 85,
            issues: [],
            suggestions: [],
        }],
    })
    dimensions: Array<{
        name: string;
        score: number;
        issues: string[];
        suggestions: string[];
    }>;

    @ApiPropertyOptional({ type: 'array' })
    suggestions: string[];

    @ApiPropertyOptional()
    summary: string;

    @ApiProperty()
    createdAt: Date;
}

/**
 * 报告列表查询 DTO
 */
export class ReviewReportQueryDto {
    @ApiPropertyOptional({ description: '页码', default: 1 })
    @IsOptional()
    @IsNumber()
    @Min(1)
    page?: number;

    @ApiPropertyOptional({ description: '每页条数', default: 20 })
    @IsOptional()
    @IsNumber()
    @Min(1)
    @Max(100)
    pageSize?: number;

    @ApiPropertyOptional({ description: '素材 ID 过滤' })
    @IsOptional()
    @IsString()
    assetId?: string;

    @ApiPropertyOptional({ description: '平台过滤' })
    @IsOptional()
    @IsString()
    platform?: string;
}
