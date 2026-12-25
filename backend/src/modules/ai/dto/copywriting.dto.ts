import { IsString, IsNotEmpty, IsOptional, IsEnum, IsArray, IsNumber, IsBoolean } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/**
 * 文案类型枚举（Task 14 SubTask 14.1）
 *
 * 设计意图：将原 generateParts（仅 4 种粒度）扩展为面向用户的 7 种文案类型，
 * 每种类型在后端 prompts/copywriting-prompts.ts 中有对应专属模板。
 * 保留 generateParts 以向后兼容旧调用方；新调用方应使用 copyType。
 */
export type CopyType =
  | 'title'
  | 'body'
  | 'script'
  | 'voiceover'
  | 'storyboard'
  | 'tags'
  | 'seo';

export class CopywritingDto {
  @ApiProperty({ description: '目标平台', enum: ['xiaohongshu', 'douyin', 'wechat_channel'] })
  @IsEnum(['xiaohongshu', 'douyin', 'wechat_channel'])
  platform: 'xiaohongshu' | 'douyin' | 'wechat_channel';

  @ApiProperty({ description: '文案风格', enum: ['professional', 'casual', 'humorous', 'emotional', 'storytelling', 'trending'] })
  @IsEnum(['professional', 'casual', 'humorous', 'emotional', 'storytelling', 'trending'])
  style: string;

  @ApiPropertyOptional({
    description: '文案类型（Task 14）：title/body/script/voiceover/storyboard/tags/seo。不传时按 generateParts 或全量生成。',
    enum: ['title', 'body', 'script', 'voiceover', 'storyboard', 'tags', 'seo'],
  })
  @IsEnum(['title', 'body', 'script', 'voiceover', 'storyboard', 'tags', 'seo'])
  @IsOptional()
  copyType?: CopyType;

  @ApiProperty({ description: '主题' })
  @IsString()
  @IsNotEmpty()
  topic: string;

  @ApiPropertyOptional({ description: '关键词', type: [String] })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  keywords?: string[];

  @ApiPropertyOptional({ description: '语气', enum: ['professional', 'casual', 'humorous', 'warm', 'urgent'] })
  @IsEnum(['professional', 'casual', 'humorous', 'warm', 'urgent'])
  @IsOptional()
  tone?: string;

  @ApiPropertyOptional({ description: '产品信息' })
  @IsString()
  @IsOptional()
  productInfo?: string;

  @ApiPropertyOptional({ description: '参考内容' })
  @IsString()
  @IsOptional()
  referenceContent?: string;

  @ApiPropertyOptional({ description: '生成部分', enum: ['title', 'body', 'hashtags', 'coverText', 'all'] })
  @IsEnum(['title', 'body', 'hashtags', 'coverText', 'all'])
  @IsOptional()
  generateParts?: 'title' | 'body' | 'hashtags' | 'coverText' | 'all';

  @ApiPropertyOptional({ description: '变体数量' })
  @IsNumber()
  @IsOptional()
  variantCount?: number;

  @ApiPropertyOptional({ description: '融合热点' })
  @IsBoolean()
  @IsOptional()
  fuseHotspots?: boolean;

  /**
   * 引用采集热点 ID（Task 14 SubTask 14.2）
   *
   * 设计意图：前端通过 CollectionReferenceDrawer 选择采集记录后，
   * 将记录 ID 传给后端，后端拉取采集内容并追加到 prompt。
   * 与 referenceContent（纯文本）互补：hotspotId 由后端解析，
   * 避免前端传递大段文本造成 URL 过长或 SSE 拼接问题。
   */
  @ApiPropertyOptional({ description: '引用的采集记录 ID（追加到 prompt 作为热点参考）' })
  @IsString()
  @IsOptional()
  hotspotId?: string;
}
