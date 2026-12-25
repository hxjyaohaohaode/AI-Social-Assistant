import { IsString, IsOptional, IsEnum, IsArray } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateContentDto {
  @ApiPropertyOptional({ description: '标题' })
  @IsString()
  @IsOptional()
  title: string;

  @ApiPropertyOptional({ description: '正文内容' })
  @IsString()
  @IsOptional()
  body: string;

  @ApiPropertyOptional({ description: '内容类型', enum: ['article', 'video', 'image', 'mixed'] })
  @IsEnum(['article', 'video', 'image', 'mixed'])
  @IsOptional()
  contentType: 'article' | 'video' | 'image' | 'mixed';

  @ApiPropertyOptional({ description: '状态', enum: ['draft', 'pending_review', 'published', 'archived'] })
  @IsEnum(['draft', 'pending_review', 'published', 'archived'])
  @IsOptional()
  status: 'draft' | 'pending_review' | 'published' | 'archived';

  @ApiPropertyOptional({ description: '目标平台' })
  @IsString()
  @IsOptional()
  platform: string;

  @ApiPropertyOptional({ description: '标签列表', type: [String] })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  hashtags: string[];

  @ApiPropertyOptional({ description: '封面文案' })
  @IsString()
  @IsOptional()
  coverText: string;

  @ApiPropertyOptional({ description: '元数据' })
  @IsOptional()
  metadata: Record<string, unknown>;
}
