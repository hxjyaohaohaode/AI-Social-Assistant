/**
 * 异步生成请求 DTO
 *
 * 设计意图：
 *   1. 统一异步生成入口的请求参数：type + params
 *   2. params 为宽松的 object 类型，由具体 type 决定内部结构
 *   3. 与同步接口（GenerateTextDto/GenerateImageDto 等）共享 params 字段定义
 *
 * 信息时效：截至 2026-07-19
 */
import { IsEnum, IsNotEmpty, IsObject, IsOptional } from 'class-validator';

/** 异步生成类型（与 AiGenerationJobType 对齐） */
export type AsyncGenerateType =
  | 'text'
  | 'image'
  | 'video'
  | 'mixcut'
  | 'viral-analyze';

/** 异步生成请求 */
export class AsyncGenerateDto {
  /** 生成类型 */
  @IsEnum(['text', 'image', 'video', 'mixcut', 'viral-analyze'] as const)
  @IsNotEmpty()
  type: AsyncGenerateType;

  /**
   * 生成参数（结构由 type 决定）：
   *   - text: GenerateTextDto
   *   - image: GenerateImageDto
   *   - video: GenerateVideoDto
   *   - mixcut: MixcutDto
   *   - viral-analyze: ViralAnalyzeDto
   */
  @IsObject()
  params: Record<string, unknown>;

  /** 客户端追踪标识（可选，用于日志关联） */
  @IsOptional()
  traceId?: string;
}
