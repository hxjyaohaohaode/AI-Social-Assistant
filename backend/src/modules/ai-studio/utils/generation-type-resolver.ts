/**
 * AI 生成类型解析工具
 *
 * 设计意图：
 *   1. 集中管理生成类型到 Provider/模型名/结果类型的映射
 *   2. 避免在 Controller 中堆砌工具方法，保持 Controller 精简
 *   3. 映射关系单一职责，便于后续扩展新的生成类型
 *
 * 信息时效：截至 2026-07-19
 */
import { AiModelProvider } from '../entities/ai-generation-history.entity';
import { AsyncGenerateDto } from '../dto/async-generate.dto';

/** 历史记录结果类型 */
export type HistoryResultType = 'text' | 'image' | 'video' | 'audio';

/**
 * 根据生成类型解析 Provider 标识
 * @param type 生成类型
 * @returns Provider 标识（用于历史记录）
 */
export function resolveProviderByType(type: string): AiModelProvider {
  switch (type) {
    case 'text':
    case 'viral-analyze':
      return 'deepseek';
    case 'image':
      return 'jimeng';
    case 'video':
      return 'kling';
    default:
      return 'deepseek';
  }
}

/**
 * 根据生成类型解析模型名
 * @param type 生成类型
 * @returns 模型名（用于历史记录）
 */
export function resolveModelNameByType(type: string): string {
  switch (type) {
    case 'text':
    case 'viral-analyze':
      return 'deepseek-v4-pro';
    case 'image':
      return 'jimeng-4.0';
    case 'video':
      return 'kling-v3';
    default:
      return 'unknown';
  }
}

/**
 * 根据生成类型解析结果类型
 * @param type 生成类型
 * @returns 结果类型（用于历史记录）
 */
export function resolveResultTypeByType(type: string): HistoryResultType {
  switch (type) {
    case 'text':
    case 'viral-analyze':
      return 'text';
    case 'image':
      return 'image';
    case 'video':
    case 'mixcut':
      return 'video';
    default:
      return 'text';
  }
}

/**
 * 从生成参数中提取 prompt 字段
 * @param dto 异步生成请求
 * @returns prompt 字符串（若无则返回空字符串）
 */
export function extractPromptFromDto(dto: AsyncGenerateDto): string {
  const prompt = (dto.params as { prompt?: unknown }).prompt;
  if (typeof prompt === 'string') return prompt;
  return '';
}
