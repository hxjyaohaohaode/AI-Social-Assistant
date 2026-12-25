import { IsString, IsUrl, IsOptional } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/**
 * 爆款分析请求 DTO
 *
 * 设计意图：
 *   原属 viral-replicator 模块，现作为选题规划的"爆款参考"能力。
 *   接收竞品内容链接与目标平台，触发 LLM 分析爆款结构。
 */
export class AnalyzeViralDto {
  @ApiProperty({ description: '竞品内容链接' })
  @IsUrl()
  sourceUrl: string;

  @ApiProperty({ description: '目标平台' })
  @IsString()
  platform: string;
}

/**
 * 生成爆款变体 DTO
 *
 * 设计意图：
 *   基于已有的爆款分析结果（analysisId），让 LLM 生成保持爆款结构但替换具体内容的变体。
 *   可选 productInfo 用于约束变体的产品方向；variantCount 控制生成数量。
 */
export class GenerateVariantsDto {
  @ApiProperty({ description: '爆款分析记录 ID' })
  @IsString()
  analysisId: string;

  @ApiPropertyOptional({ description: '产品信息（可选，约束变体方向）' })
  @IsString()
  @IsOptional()
  productInfo?: string;

  @ApiPropertyOptional({ description: '变体数量（字符串形式，向后兼容）' })
  @IsString()
  @IsOptional()
  variantCount?: string;
}
