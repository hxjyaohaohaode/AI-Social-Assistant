/**
 * 上传智能素材 DTO
 *
 * 设计意图：
 *   1. type 由前端显式声明（image/video），避免仅靠 mimetype 误判
 *   2. metadata 承载分辨率/时长/拍摄参数等扩展信息，宽泛 JSON 字段
 *   3. source 区分上传/AI生成/导入，便于溯源统计
 *   4. file 字段不在 DTO 内，由 @UploadedFile() 装饰器单独接收
 *
 * 信息时效：截至 2026-07-18
 */
import {
  IsString,
  IsOptional,
  IsEnum,
  IsObject,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export type AssetType = 'image' | 'video';
export type AssetSource = 'upload' | 'ai_generated' | 'imported';

export class UploadAssetDto {
  @ApiProperty({
    description: '素材类型：image 或 video',
    enum: ['image', 'video'],
    example: 'image',
  })
  @IsEnum(['image', 'video'] as const)
  type: AssetType;

  @ApiPropertyOptional({
    description: '素材元数据（分辨率/时长/拍摄参数等）',
    example: { width: 1920, height: 1080, duration: 0 },
  })
  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;

  @ApiPropertyOptional({
    description: '素材来源',
    enum: ['upload', 'ai_generated', 'imported'],
    example: 'upload',
  })
  @IsOptional()
  @IsEnum(['upload', 'ai_generated', 'imported'] as const)
  source?: AssetSource;
}
