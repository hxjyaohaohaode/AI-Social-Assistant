/**
 * 更新智能素材 DTO
 *
 * 设计意图：
 *   1. 仅允许更新 filePath 与 metadata，避免 type/source 被篡改破坏溯源
 *   2. 所有字段可选，支持部分更新
 *
 * 信息时效：截至 2026-07-18
 */
import { IsString, IsOptional, IsObject } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateAssetDto {
  @ApiPropertyOptional({
    description: '更新后的文件路径',
    example: 'uploads/smart-assets/xxx.jpg',
  })
  @IsOptional()
  @IsString()
  filePath?: string;

  @ApiPropertyOptional({
    description: '更新后的元数据',
    example: { width: 1920, height: 1080 },
  })
  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}
