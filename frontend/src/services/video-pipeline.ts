import { post } from './api';

export interface PipelineGenerateParams {
  topic: string;
  platform?: string;
  style?: string;
  targetDuration?: number;
  enableBgm?: boolean;
  ttsVoice?: string;
  variantCount?: number;
  /** 分镜数量（用户可控，后端 planStoryboard 据此划分镜头） */
  nScenes?: number;
}

export interface PipelineStep {
  name: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  startedAt?: string;
  completedAt?: string;
  result?: Record<string, unknown>;
  error?: string;
}

export interface PipelineVideoResult {
  title: string;
  description: string;
  videoUrl: string;
  coverUrl: string;
  duration: number;
  script: string;
  subtitles?: Array<{ text: string; start: number; end: number }>;
  storyboard?: Array<{
    segmentIndex: number;
    narration: string;
    imagePrompt: string;
    imageUrl?: string;
    audioUrl?: string;
    duration: number;
  }>;
}

export interface PipelineResult {
  taskId: string;
  status: 'completed' | 'failed';
  videos: PipelineVideoResult[];
  steps: PipelineStep[];
  totalTime: number;
}

export interface TtsSynthesizeParams {
  text: string;
  engine?: string;
  voice?: string;
  rate?: number;
}

export interface TtsResult {
  audioUrl: string;
  duration: number;
  engine: string;
  voice: string;
  subtitles?: Array<{ text: string; start: number; end: number }>;
}

export function generatePipeline(data: PipelineGenerateParams) {
  return post<PipelineResult>('/ai/pipeline/generate', data);
}

export function quickGenerate(topic: string, platform?: string) {
  return post<PipelineResult>('/ai/pipeline/quick', { topic, platform });
}

export function synthesizeTts(data: TtsSynthesizeParams) {
  return post<TtsResult>('/ai/tts/synthesize', data);
}
