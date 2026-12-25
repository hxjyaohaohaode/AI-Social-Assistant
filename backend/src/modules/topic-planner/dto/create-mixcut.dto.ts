import { IsString, IsArray, IsNumber, IsOptional, Min, Max } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/**
 * 创建混剪任务 DTO
 *
 * 设计意图：
 *   原属 mixcut 模块，现作为选题规划的"内容创作工具"。
 *   接收素材 ID 列表、目标平台、风格、数量、时长范围等参数，创建异步混剪任务。
 */
export class CreateMixcutDto {
  @ApiProperty({ description: '素材 ID 列表', type: [String] })
  @IsArray()
  @IsString({ each: true })
  assetIds: string[];

  @ApiProperty({ description: '目标平台' })
  @IsString()
  platform: string;

  @ApiProperty({ description: '混剪风格' })
  @IsString()
  style: string;

  @ApiPropertyOptional({ description: '生成视频数量（1-20）', default: 5 })
  @IsNumber()
  @Min(1)
  @Max(20)
  @IsOptional()
  count?: number;

  @ApiPropertyOptional({ description: '视频最小时长（秒）', default: 15 })
  @IsNumber()
  @Min(5)
  @Max(300)
  @IsOptional()
  durationMin?: number;

  @ApiPropertyOptional({ description: '视频最大时长（秒）', default: 60 })
  @IsNumber()
  @Min(5)
  @Max(300)
  @IsOptional()
  durationMax?: number;

  @ApiPropertyOptional({ description: '主题（可选）' })
  @IsString()
  @IsOptional()
  topic?: string;

  @ApiPropertyOptional({ description: 'BGM 风格（可选）' })
  @IsString()
  @IsOptional()
  bgmStyle?: string;

  @ApiPropertyOptional({ description: '字幕列表（可选）', type: [String] })
  @IsOptional()
  @IsString({ each: true })
  captions?: string[];
}
