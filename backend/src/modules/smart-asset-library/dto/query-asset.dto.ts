/**
 * 查询素材列表 DTO
 *
 * 设计意图：
 *   1. 支持按 type/tags/clusterId 多维筛选
 *   2. tags 为标签值数组，匹配素材的任一标签即命中（OR 语义）
 *   3. page/pageSize 标准分页参数
 *
 * 信息时效：截至 2026-07-18
 */
import {
  IsString,
  IsOptional,
  IsArray,
  IsNumber,
  IsEnum,
  Min,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class QueryAssetDto {
  @ApiPropertyOptional({
    description: '素材类型过滤',
    enum: ['image', 'video'],
  })
  @IsOptional()
  @IsEnum(['image', 'video'] as const)
  type?: 'image' | 'video';

  @ApiPropertyOptional({
    description: '标签值列表（OR 匹配）',
    type: [String],
    example: ['小虎子', '奔跑'],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @ApiPropertyOptional({ description: '聚类 ID 过滤' })
  @IsOptional()
  @IsString()
  clusterId?: string;

  @ApiPropertyOptional({ description: '页码', example: 1 })
  @IsOptional()
  @IsNumber()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ description: '每页数量', example: 20 })
  @IsOptional()
  @IsNumber()
  @Min(1)
  pageSize?: number;
}
