/**
 * 批量打标签 DTO
 *
 * 设计意图：
 *   1. 支持一次为多个素材批量打多组标签，减少网络往返
 *   2. tags 为标签对象数组，每项含 tagType/tagValue/confidence/source
 *   3. 所有 assetIds 共享同一组 tags，适用于"同一批次统一标注"场景
 *
 * 信息时效：截至 2026-07-18
 */
import {
  IsArray,
  IsString,
  IsOptional,
  IsNumber,
  IsEnum,
  Min,
  Max,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AssetTagType } from '../entities/smart-asset-tag.entity';

/** 单个标签项 */
export class TagItemDto {
  @ApiProperty({
    description: '标签维度类型',
    enum: [
      'person', 'scene', 'action', 'prop', 'emotion',
      'brand', 'time', 'light', 'composition', 'style', 'custom',
    ],
  })
  @IsEnum([
    'person', 'scene', 'action', 'prop', 'emotion',
    'brand', 'time', 'light', 'composition', 'style', 'custom',
  ] as const)
  tagType: AssetTagType;

  @ApiProperty({ description: '标签值' })
  @IsString()
  tagValue: string;

  @ApiPropertyOptional({ description: '置信度（0-1）' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1)
  confidence?: number;

  @ApiPropertyOptional({ description: '来源', enum: ['manual', 'ai'] })
  @IsOptional()
  @IsEnum(['manual', 'ai'] as const)
  source?: 'manual' | 'ai';
}

export class BatchTagDto {
  @ApiProperty({
    description: '素材 ID 列表',
    type: [String],
    example: ['uuid-1', 'uuid-2'],
  })
  @IsArray()
  @IsString({ each: true })
  assetIds: string[];

  @ApiProperty({
    description: '标签列表',
    type: [TagItemDto],
  })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TagItemDto)
  tags: TagItemDto[];
}
