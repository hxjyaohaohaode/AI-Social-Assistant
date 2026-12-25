import { IsString, IsNotEmpty, IsOptional, IsEnum, IsNumber, IsArray, IsBoolean } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ImageGenerationDto {
  @ApiProperty({ description: '图片描述提示词' })
  @IsString()
  @IsNotEmpty()
  prompt: string;

  @ApiPropertyOptional({ description: '负面提示词' })
  @IsString()
  @IsOptional()
  negativePrompt?: string;

  @ApiPropertyOptional({ description: '风格', enum: ['realistic', 'anime', 'illustration', '3d', 'watercolor', 'cyberpunk', 'oil_painting', 'pixel_art', 'chinese_ink', 'flat_design'] })
  @IsEnum(['realistic', 'anime', 'illustration', '3d', 'watercolor', 'cyberpunk', 'oil_painting', 'pixel_art', 'chinese_ink', 'flat_design'])
  @IsOptional()
  style?: string;

  @ApiPropertyOptional({ description: '宽高比', enum: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'] })
  @IsEnum(['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'])
  @IsOptional()
  aspectRatio?: string;

  @ApiPropertyOptional({ description: '生成数量(1-4)' })
  @IsNumber()
  @IsOptional()
  count?: number;

  @ApiPropertyOptional({ description: '目标平台' })
  @IsString()
  @IsOptional()
  platform?: string;

  @ApiPropertyOptional({ description: '指定生成模型' })
  @IsString()
  @IsOptional()
  model?: string;

  @ApiPropertyOptional({ description: '随机种子' })
  @IsNumber()
  @IsOptional()
  seed?: number;

  @ApiPropertyOptional({ description: '生成模式', enum: ['text2image', 'image2image'] })
  @IsEnum(['text2image', 'image2image'])
  @IsOptional()
  generationMode?: 'text2image' | 'image2image';

  @ApiPropertyOptional({ description: '参考图片URL列表（图生图模式，最多10张）' })
  @IsArray()
  @IsOptional()
  referenceImageUrls?: string[];

  @ApiPropertyOptional({ description: '参考图影响程度(0-1)' })
  @IsNumber()
  @IsOptional()
  imageFidelity?: number;

  @ApiPropertyOptional({ description: '是否启用提示词优化' })
  @IsBoolean()
  @IsOptional()
  optimizePrompt?: boolean;
}
