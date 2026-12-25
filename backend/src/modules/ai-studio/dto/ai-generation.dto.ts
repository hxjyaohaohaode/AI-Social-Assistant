/**
 * AI 生成中心 DTO 定义
 *
 * 设计意图：
 *   1. 将文本/图片/视频/混剪/爆款分析/TTS 等多种生成请求的入参集中管理
 *   2. 使用 class-validator 装饰器实现输入校验，配合全局 ValidationPipe 自动校验
 *   3. 类型严格：所有字段显式标注，避免 any，符合项目"代码质量底线"
 *
 * 信息时效：截至 2026-07-18
 */
import {
  IsString,
  IsOptional,
  IsNumber,
  IsArray,
  IsNotEmpty,
  IsEnum,
  Min,
  Max,
  IsUrl,
} from 'class-validator';

/** 文本生成类型 */
export type TextGenType =
  | 'topic' // 选题
  | 'copywriting' // 文案
  | 'script' // 脚本
  | 'talk' // 话术
  | 'general'; // 通用

/** 文本生成请求 */
export class GenerateTextDto {
  @IsString() @IsNotEmpty()
  prompt: string;

  @IsString() @IsOptional()
  systemPrompt?: string;

  @IsEnum(['topic', 'copywriting', 'script', 'talk', 'general'] as const)
  @IsOptional()
  type?: TextGenType;

  @IsNumber() @Min(0) @Max(2) @IsOptional()
  temperature?: number;

  @IsNumber() @Min(1) @Max(8192) @IsOptional()
  maxTokens?: number;

  /** 指定模型 ID，未指定时使用默认 deepseek-v4-pro */
  @IsString() @IsOptional()
  model?: string;
}

/** 图片生成请求 */
export class GenerateImageDto {
  @IsString() @IsNotEmpty()
  prompt: string;

  /**
   * 客户端幂等键（Task 3.3）：提供时启用 Redis SETNX 短窗口去重，
   * 防止 Key 轮换重试与重复提交造成重复计费/重复生成
   */
  @IsString() @IsOptional()
  requestId?: string;

  @IsString() @IsOptional()
  negativePrompt?: string;

  /** 图生图参考图 URL（公网可访问） */
  @IsUrl() @IsOptional()
  referenceImageUrl?: string;

  /** 宽高比：1:1 / 16:9 / 9:16 / 4:3 / 3:4 */
  @IsString() @IsOptional()
  aspectRatio?: string;

  @IsString() @IsOptional()
  style?: string;

  @IsNumber() @Min(1) @Max(4) @IsOptional()
  n?: number;
}

/** 视频生成请求 */
export class GenerateVideoDto {
  @IsString() @IsNotEmpty()
  prompt: string;

  /** 图生视频参考图 URL */
  @IsUrl() @IsOptional()
  referenceImageUrl?: string;

  /** 视频时长（秒），可灵 V3 支持 5/10 */
  @IsNumber() @Min(1) @Max(15) @IsOptional()
  duration?: number;

  @IsEnum(['480p', '720p', '1080p'] as const)
  @IsOptional()
  resolution?: '480p' | '720p' | '1080p';
}

/** 混剪请求 */
export class MixcutDto {
  @IsArray()
  @IsString({ each: true })
  assetIds: string[];

  @IsString() @IsOptional()
  style?: string;

  @IsNumber() @Min(1) @Max(20) @IsOptional()
  count?: number;
}

/** 爆款分析请求 */
export class ViralAnalyzeDto {
  @IsUrl()
  contentUrl: string;

  @IsEnum(['douyin', 'xiaohongshu', 'wechat_channel', 'bilibili'] as const)
  @IsOptional()
  platform?: 'douyin' | 'xiaohongshu' | 'wechat_channel' | 'bilibili';
}

/** TTS 语音合成请求 */
export class TtsSynthesizeDto {
  @IsString() @IsNotEmpty()
  text: string;

  @IsEnum(['edge', 'doubao', 'minimax'] as const)
  @IsOptional()
  engine?: 'edge' | 'doubao' | 'minimax';

  @IsString() @IsOptional()
  voice?: string;

  @IsNumber() @Min(0.5) @Max(2) @IsOptional()
  rate?: number;

  @IsNumber() @Min(-20) @Max(20) @IsOptional()
  pitch?: number;

  @IsEnum(['mp3', 'wav', 'ogg'] as const)
  @IsOptional()
  format?: 'mp3' | 'wav' | 'ogg';
}

/** 生成历史查询 */
export class HistoryQueryDto {
  @IsNumber() @Min(1) @IsOptional()
  page?: number;

  @IsNumber() @Min(1) @Max(100) @IsOptional()
  pageSize?: number;

  @IsString() @IsOptional()
  provider?: string;

  @IsEnum(['text', 'image', 'video', 'audio'] as const)
  @IsOptional()
  resultType?: 'text' | 'image' | 'video' | 'audio';

  @IsEnum(['pending', 'processing', 'completed', 'failed'] as const)
  @IsOptional()
  status?: 'pending' | 'processing' | 'completed' | 'failed';
}
