/**
 * 创建素材关系 DTO
 *
 * 设计意图：
 *   1. fromAssetId/toAssetId 定义有向关系，支持 prequel_of/sequel_of 等有序关系
 *   2. relationType 覆盖 6 类语义关系，与 AssetRelationType 保持一致
 *   3. confidence 用于 AI 推断关系的不确定性表达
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
import { AssetRelationType } from '../entities/smart-asset-relation.entity';

export class CreateRelationDto {
  @ApiProperty({ description: '关系起点素材 ID' })
  @IsString()
  fromAssetId: string;

  @ApiProperty({ description: '关系终点素材 ID' })
  @IsString()
  toAssetId: string;

  @ApiProperty({
    description: '关系类型',
    enum: [
      'same_person', 'same_scene', 'variant_of',
      'prequel_of', 'sequel_of', 'style_of',
    ],
    example: 'same_person',
  })
  @IsEnum([
    'same_person', 'same_scene', 'variant_of',
    'prequel_of', 'sequel_of', 'style_of',
  ] as const)
  relationType: AssetRelationType;

  @ApiPropertyOptional({
    description: 'AI 推断置信度（0-1）',
    example: 0.88,
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1)
  confidence?: number;
}
