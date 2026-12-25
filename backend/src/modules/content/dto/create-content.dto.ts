import { IsString, IsNotEmpty, IsOptional, IsEnum, IsArray } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateContentDto {
  @ApiProperty({ description: '标题' })
  @IsString()
  @IsNotEmpty()
  title: string;

  @ApiProperty({ description: '正文内容' })
  @IsString()
  @IsOptional()
  body?: string;

  @ApiProperty({ description: '内容类型', enum: ['article', 'video', 'image', 'mixed'] })
  @IsEnum(['article', 'video', 'image', 'mixed'])
  contentType: 'article' | 'video' | 'image' | 'mixed';

  @ApiPropertyOptional({ description: '目标平台' })
  @IsString()
  @IsOptional()
  platform?: string;

  @ApiPropertyOptional({ description: '标签列表', type: [String] })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  hashtags?: string[];

  @ApiPropertyOptional({ description: '封面文案' })
  @IsString()
  @IsOptional()
  coverText?: string;

  @ApiPropertyOptional({ description: '关联选题 ID（Task 4.1 主闭环：选题→创作血缘引用）' })
  @IsString()
  @IsOptional()
  topicId?: string;

  @ApiPropertyOptional({ description: '元数据' })
  @IsOptional()
  metadata?: Record<string, unknown>;
}
