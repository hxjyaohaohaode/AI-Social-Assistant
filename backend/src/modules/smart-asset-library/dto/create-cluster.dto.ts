/**
 * 创建聚类 DTO
 *
 * 设计意图：
 *   1. clusterName 用户可读，clusterType 决定聚类语义
 *   2. assetIds 为初始加入的素材列表，至少 1 个
 *   3. description 可选，用于聚类说明
 *
 * 信息时效：截至 2026-07-18
 */
import {
  IsString,
  IsOptional,
  IsArray,
  IsEnum,
  ArrayMinSize,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ClusterType } from '../entities/smart-asset-cluster.entity';

export class CreateClusterDto {
  @ApiProperty({ description: '聚类名称', example: '小虎子 IP 矩阵' })
  @IsString()
  clusterName: string;

  @ApiProperty({
    description: '聚类类型',
    enum: ['person_ip', 'scene_group', 'style_group'],
    example: 'person_ip',
  })
  @IsEnum(['person_ip', 'scene_group', 'style_group'] as const)
  clusterType: ClusterType;

  @ApiPropertyOptional({ description: '聚类描述' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({
    description: '素材 ID 列表（至少 1 个）',
    type: [String],
    example: ['uuid-1', 'uuid-2'],
  })
  @IsArray()
  @IsString({ each: true })
  @ArrayMinSize(1)
  assetIds: string[];
}
