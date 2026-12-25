/**
 * 创建素材标签 DTO
 *
 * 设计意图：
 *   1. tagType 覆盖 11 个维度，与 SmartAssetTagEntity.AssetTagType 保持一致
 *   2. confidence 仅 AI 标签需要，manual 标签可为空
 *   3. source 区分人工标注与 AI 识别，支持后续审核回填
 *
 * 信息时效：截至 2026-07-18
 */
import {
  IsString,
  IsOptional,
  IsNumber,
  IsEnum,
  Min,
  Max,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AssetTagType } from '../entities/smart-asset-tag.entity';

export class CreateTagDto {
  @ApiProperty({ description: '关联的素材 ID', example: 'uuid-xxx' })
  @IsString()
  assetId: string;

  @ApiProperty({
    description: '标签维度类型',
    enum: [
      'person', 'scene', 'action', 'prop', 'emotion',
      'brand', 'time', 'light', 'composition', 'style', 'custom',
    ],
    example: 'person',
  })
  @IsEnum([
    'person', 'scene', 'action', 'prop', 'emotion',
    'brand', 'time', 'light', 'composition', 'style', 'custom',
  ] as const)
  tagType: AssetTagType;

  @ApiProperty({ description: '标签值', example: '小虎子' })
  @IsString()
  tagValue: string;

  @ApiPropertyOptional({
    description: 'AI 识别置信度（0-1），manual 标签可为空',
    example: 0.95,
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1)
  confidence?: number;

  @ApiPropertyOptional({
    description: '标签来源',
    enum: ['manual', 'ai'],
    example: 'manual',
  })
  @IsOptional()
  @IsEnum(['manual', 'ai'] as const)
  source?: 'manual' | 'ai';
}
