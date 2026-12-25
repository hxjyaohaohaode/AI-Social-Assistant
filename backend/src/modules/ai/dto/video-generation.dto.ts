import { IsString, IsNotEmpty, IsOptional, IsEnum, IsNumber, IsBoolean, IsArray, ValidateNested } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';

/**
 * 字幕样式参数。
 *
 * 设计意图：将字幕烧录配置从前端透传到后端视频后处理服务，
 * 在合成阶段统一烧录到最终视频。所有颜色采用灰度调和后的非纯硬色。
 */
export class SubtitleStyleDto {
  @ApiPropertyOptional({ description: '字体家族' })
  @IsString()
  @IsOptional()
  fontFamily?: string;

  @ApiPropertyOptional({ description: '字号(px,基于1080p基准)' })
  @IsNumber()
  @IsOptional()
  fontSize?: number;

  @ApiPropertyOptional({ description: '字体颜色' })
  @IsString()
  @IsOptional()
  color?: string;

  @ApiPropertyOptional({ description: '字幕位置', enum: ['bottom', 'top', 'center'] })
  @IsEnum(['bottom', 'top', 'center'])
  @IsOptional()
  position?: 'bottom' | 'top' | 'center';

  @ApiPropertyOptional({ description: '描边颜色' })
  @IsString()
  @IsOptional()
  strokeColor?: string;

  @ApiPropertyOptional({ description: '描边宽度(px,0表示无描边)' })
  @IsNumber()
  @IsOptional()
  strokeWidth?: number;

  @ApiPropertyOptional({ description: '背景色(半透明)' })
  @IsString()
  @IsOptional()
  backgroundColor?: string;
}

export class VideoGenerationDto {
  @ApiProperty({ description: '视频描述提示词' })
  @IsString()
  @IsNotEmpty()
  prompt: string;

  @ApiPropertyOptional({ description: '负面提示词' })
  @IsString()
  @IsOptional()
  negativePrompt?: string;

  @ApiPropertyOptional({ description: '时长(秒)', enum: [5, 10, 15, 30, 60, 120] })
  @IsNumber()
  @IsOptional()
  duration?: number;

  @ApiPropertyOptional({ description: '模式', enum: ['std', 'pro'] })
  @IsEnum(['std', 'pro'])
  @IsOptional()
  mode?: 'std' | 'pro';

  @ApiPropertyOptional({ description: '宽高比', enum: ['16:9', '9:16', '1:1', '3:4', '4:3'] })
  @IsEnum(['16:9', '9:16', '1:1', '3:4', '4:3'])
  @IsOptional()
  aspectRatio?: '16:9' | '9:16' | '1:1' | '3:4' | '4:3';

  @ApiPropertyOptional({ description: '是否带声音' })
  @IsBoolean()
  @IsOptional()
  sound?: boolean;

  @ApiPropertyOptional({ description: '生成模式', enum: ['text2video', 'image2video', 'video2video'] })
  @IsEnum(['text2video', 'image2video', 'video2video'])
  @IsOptional()
  generationMode?: 'text2video' | 'image2video' | 'video2video';

  @ApiPropertyOptional({ description: '首帧图片URL（图生视频模式）' })
  @IsString()
  @IsOptional()
  imageUrl?: string;

  @ApiPropertyOptional({ description: '尾帧图片URL（首尾帧控制模式）' })
  @IsString()
  @IsOptional()
  imageTailUrl?: string;

  @ApiPropertyOptional({ description: '参考视频URL（视频生视频模式）' })
  @IsString()
  @IsOptional()
  videoUrl?: string;

  @ApiPropertyOptional({ description: '视频参考类型', enum: ['feature', 'base'] })
  @IsEnum(['feature', 'base'])
  @IsOptional()
  videoReferType?: 'feature' | 'base';

  @ApiPropertyOptional({ description: '创意自由度(0-1)' })
  @IsNumber()
  @IsOptional()
  cfgScale?: number;

  @ApiPropertyOptional({ description: '随机种子' })
  @IsNumber()
  @IsOptional()
  seed?: number;

  @ApiPropertyOptional({ description: '是否启用提示词优化' })
  @IsBoolean()
  @IsOptional()
  optimizePrompt?: boolean;

  @ApiPropertyOptional({ description: '目标平台' })
  @IsString()
  @IsOptional()
  platform?: string;

  @ApiPropertyOptional({ description: '帧率(fps)', enum: [24, 30, 60] })
  @IsNumber()
  @IsOptional()
  fps?: number;

  @ApiPropertyOptional({ description: '输出分辨率档位', enum: ['720p', '1080p', '4k'] })
  @IsEnum(['720p', '1080p', '4k'])
  @IsOptional()
  resolution?: '720p' | '1080p' | '4k';

  @ApiPropertyOptional({ description: '字幕样式配置', type: SubtitleStyleDto })
  @ValidateNested()
  @Type(() => SubtitleStyleDto)
  @IsOptional()
  subtitleStyle?: SubtitleStyleDto;

  @ApiPropertyOptional({ description: 'BGM素材ID' })
  @IsString()
  @IsOptional()
  bgmAssetId?: string;

  @ApiPropertyOptional({ description: '转场效果', enum: ['none', 'fade', 'slide', 'zoom', 'rotate'] })
  @IsEnum(['none', 'fade', 'slide', 'zoom', 'rotate'])
  @IsOptional()
  transition?: 'none' | 'fade' | 'slide' | 'zoom' | 'rotate';

  @ApiPropertyOptional({ description: '片头素材ID' })
  @IsString()
  @IsOptional()
  introAssetId?: string;

  @ApiPropertyOptional({ description: '片尾素材ID' })
  @IsString()
  @IsOptional()
  outroAssetId?: string;
}
