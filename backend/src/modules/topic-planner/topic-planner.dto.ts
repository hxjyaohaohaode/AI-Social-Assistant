import {
  IsString,
  IsOptional,
  IsEnum,
  IsArray,
  IsNumber,
  Min,
  Max,
  IsNotEmpty,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateTopicDto {
  @ApiProperty({ description: '选题标题' })
  @IsString()
  @IsNotEmpty()
  title: string;

  @ApiProperty({ description: '选题描述' })
  @IsString()
  @IsNotEmpty()
  description: string;

  @ApiProperty({ description: '目标平台' })
  @IsString()
  platform: string;

  @ApiPropertyOptional({ description: '内容形式', default: 'short_video' })
  @IsString()
  @IsOptional()
  contentFormat?: string;

  @ApiPropertyOptional({ description: '预期效果评分 1-10' })
  @IsNumber()
  @Min(0)
  @Max(10)
  @IsOptional()
  expectedEffect?: number;

  @ApiPropertyOptional({ description: '创作难度 1-10' })
  @IsNumber()
  @Min(1)
  @Max(10)
  @IsOptional()
  difficulty?: number;

  @ApiPropertyOptional({ description: '差异化策略' })
  @IsString()
  @IsOptional()
  differentiation?: string;

  @ApiPropertyOptional({ description: '目标受众' })
  @IsString()
  @IsOptional()
  targetAudience?: string;

  @ApiPropertyOptional({ description: '核心关键词', type: [String] })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  keywords?: string[];

  @ApiPropertyOptional({ description: '关联爆款分析 ID' })
  @IsString()
  @IsOptional()
  viralAnalysisId?: string;
}

export class RecommendTopicsDto {
  @ApiProperty({ description: '目标平台' })
  @IsString()
  platform: string;

  @ApiPropertyOptional({ description: '行业/领域' })
  @IsString()
  @IsOptional()
  industry?: string;

  @ApiPropertyOptional({ description: '目标受众' })
  @IsString()
  @IsOptional()
  targetAudience?: string;

  @ApiPropertyOptional({ description: '关联爆款分析 ID' })
  @IsString()
  @IsOptional()
  viralAnalysisId?: string;

  @ApiPropertyOptional({ description: '推荐数量', default: 5 })
  @IsNumber()
  @Min(1)
  @Max(20)
  @IsOptional()
  count?: number;
}

export class UpdateTopicStatusDto {
  @ApiProperty({
    description: '选题状态',
    enum: ['draft', 'approved', 'in_progress', 'completed', 'archived'],
  })
  @IsEnum(['draft', 'approved', 'in_progress', 'completed', 'archived'])
  status: 'draft' | 'approved' | 'in_progress' | 'completed' | 'archived';
}

/**
 * Task 11: 基于采集热点生成选题建议 DTO
 *
 * 设计意图：
 *   - 接收一组采集内容 ID（hotspotIds），后端拉取对应内容后调用 LLM 生成 5-10 个选题
 *   - count 控制生成数量上限，默认 5，最小 1，最大 10
 *   - platform 可选，用于约束选题的目标平台倾向
 */
export class GenerateFromHotspotsDto {
  @ApiProperty({
    description: '采集热点内容 ID 列表',
    type: [String],
  })
  @IsArray()
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  hotspotIds: string[];

  @ApiPropertyOptional({ description: '生成选题数量（1-10）', default: 5 })
  @IsNumber()
  @Min(1)
  @Max(10)
  @IsOptional()
  count?: number;

  @ApiPropertyOptional({ description: '目标平台（可选，约束选题倾向）' })
  @IsString()
  @IsOptional()
  platform?: string;
}

/**
 * Task 17.3: 基于数据洞察显式创建选题 DTO
 *
 * 设计意图：
 *   - 供前端"数据驱动建议"卡片中的"采纳为选题"按钮显式调用
 *   - 与 InsightsService 内部自动调用 createTopicFromInsight 互补
 *   - 包含洞察元数据（来源内容 ID/标题/预期播放量/洞察原因）
 */
export class CreateTopicFromInsightDto {
  @ApiProperty({ description: '选题标题' })
  @IsString()
  @IsNotEmpty()
  title: string;

  @ApiProperty({ description: '选题描述' })
  @IsString()
  @IsNotEmpty()
  description: string;

  @ApiProperty({ description: '目标平台' })
  @IsString()
  platform: string;

  @ApiPropertyOptional({ description: '内容形式', default: 'short_video' })
  @IsString()
  @IsOptional()
  contentFormat?: string;

  @ApiPropertyOptional({ description: '预期效果评分 1-10' })
  @IsNumber()
  @Min(0)
  @Max(10)
  @IsOptional()
  expectedEffect?: number;

  @ApiPropertyOptional({ description: '创作难度 1-10' })
  @IsNumber()
  @Min(1)
  @Max(10)
  @IsOptional()
  difficulty?: number;

  @ApiPropertyOptional({ description: '差异化策略' })
  @IsString()
  @IsOptional()
  differentiation?: string;

  @ApiPropertyOptional({ description: '目标受众' })
  @IsString()
  @IsOptional()
  targetAudience?: string;

  @ApiPropertyOptional({ description: '核心关键词', type: [String] })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  keywords?: string[];

  @ApiPropertyOptional({ description: '流量级别', enum: ['low', 'medium', 'high', 'viral'] })
  @IsEnum(['low', 'medium', 'high', 'viral'])
  @IsOptional()
  trafficLevel?: 'low' | 'medium' | 'high' | 'viral';

  @ApiPropertyOptional({ description: 'AI 推荐理由' })
  @IsString()
  @IsOptional()
  aiReason?: string;

  @ApiProperty({ description: '洞察元数据（来源内容信息）' })
  @IsNotEmpty()
  insightMeta: {
    sourceContentId: string;
    sourceContentTitle?: string;
    expectedPlays?: number;
    insightReason?: string;
  };
}
