import { get, post } from './api';
import type { AiTask, CopywritingParams, ImageGenerationParams, VideoGenerationParams, VideoContinueParams, AiTaskListParams } from '@/types/ai';

export function generateCopywriting(data: CopywritingParams) {
  return post<AiTask>('/ai/copywriting/generate', data);
}

export function generateImage(data: ImageGenerationParams) {
  return post<AiTask>('/ai/image/generate', data);
}

export function generateVideo(data: VideoGenerationParams) {
  return post<AiTask>('/ai/video/generate', data);
}

export function continueLongVideo(taskId: string, data: VideoContinueParams) {
  return post<AiTask>(`/ai/video/continue/${taskId}`, data);
}

export function getAiTasks(params: AiTaskListParams) {
  return get<{ items: AiTask[]; total: number }>('/ai/tasks', { params });
}

export function getAiTask(id: string) {
  return get<AiTask>(`/ai/tasks/${id}`);
}

export function getAiTaskStatus(id: string) {
  return get<Record<string, unknown>>(`/ai/tasks/${id}/status`);
}

/**
 * 语义化创作统一生成接口
 *
 * 后端路由：POST /api/ai-studio/generate
 * 接收语义化创作请求（提示词 + 匹配素材 + 模式参数），返回 AI 任务
 *
 * [待后端实测验证] 假设后端提供该统一入口，内部根据 outputType 分发到具体生成器
 */
export interface SemanticGenerateParams {
  /** 用户输入的自然语言描述 */
  prompt: string;
  /** 输出类型：image=图片 / video=视频 / copywriting=文案 */
  outputType: 'image' | 'video' | 'copywriting';
  /** 匹配到的素材 ID 列表（参考素材） */
  referenceAssetIds?: string[];
  /** AI 模型选择（如 seedream / kling / deepseek） */
  model?: string;
  /** 控制方式（text2image / image2image / controlnet 等） */
  controlMode?: string;
  /** 一键模式标记（后端可据此跳过部分确认步骤） */
  oneClick?: boolean;
  /** 额外生成参数 */
  extraParams?: Record<string, unknown>;
}

export function generateSemanticContent(data: SemanticGenerateParams) {
  return post<AiTask>('/ai-generation/generate', data);
}
