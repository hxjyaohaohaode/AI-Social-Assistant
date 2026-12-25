/**
 * 语义搜索 DTO
 *
 * 设计意图：
 *   1. query 为自然语言描述（如"小虎子跑了起来"），由 LLM 抽取实体与动作
 *   2. limit 控制返回数量，默认 10
 *   3. type 可限定仅搜图片或视频，不传则全部
 *
 * 信息时效：截至 2026-07-18
 */
import { IsString, IsOptional, IsNumber, IsEnum, Min } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class SemanticSearchDto {
  @ApiProperty({
    description: '自然语言查询语句',
    example: '小虎子跑了起来',
  })
  @IsString()
  query: string;

  @ApiPropertyOptional({
    description: '返回数量上限',
    example: 10,
  })
  @IsOptional()
  @IsNumber()
  @Min(1)
  limit?: number;

  @ApiPropertyOptional({
    description: '素材类型过滤',
    enum: ['image', 'video'],
  })
  @IsOptional()
  @IsEnum(['image', 'video'] as const)
  type?: 'image' | 'video';
}
