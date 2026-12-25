export interface MixcutTask {
  id: string;
  assetIds: string[];
  platform: string;
  style: string;
  count: number;
  durationMin?: number;
  durationMax?: number;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  progress: number;
  /** 后端返回的任务结果（包含 videos 和 segmentPlan） */
  result: MixcutTaskResult;
  createdBy?: string;
  createdAt: string;
  completedAt?: string;
  errorMessage?: string;
}

export interface MixcutTaskResult {
  videos: MixcutVideoResult[];
  segmentPlan: MixcutSegmentPlan[];
  generatedCount: number;
  totalDuration: number;
}

export interface MixcutVideoResult {
  id: string;
  videoUrl: string;
  coverUrl: string;
  duration: number;
  title: string;
  description: string;
  sourceAssetIds: string[];
  generationType: 'ai_generated' | 'template_blend' | 'raw_concat';
  resolution?: string;
}

export interface MixcutSegmentPlan {
  segmentIndex: number;
  assetIds: string[];
  transition: string;
  duration: number;
  prompt: string;
  caption?: string;
  effect?: string;
}

export interface MixcutCreateParams {
  assetIds: string[];
  platform: string;
  style: string;
  count: number;
  durationMin?: number;
  durationMax?: number;
  topic?: string;
  bgmStyle?: string;
  captions?: string[];
}

// 以下字段与后端 ViralAnalysisEntity (viral-analysis.entity.ts) 完全对齐
// structure / style 为 simple-json，hashtags 为 simple-array
export interface ViralAnalysis {
  id: string;
  userId?: string;
  sourceUrl: string;
  platform: string;
  structure: ViralContentStructure;
  style: ViralStyleInfo;
  hashtags: string[];
  /** LLM 生成的变体数组，结构为 { title, hook, script, hashtags }[] */
  variants?: ViralVariant[];
  status?: string;
  createdAt: string;
}

export interface ViralContentStructure {
  hook: string;
  painPoint: string;
  solution: string;
  cta: string;
}

/** 对齐后端 entity.style: { visualStyle, tone, pace } */
export interface ViralStyleInfo {
  visualStyle: string;
  tone: string;
  pace: string;
}

/** 后端 LLM 返回的变体结构（parseVariantsResult 解析的 JSON 数组元素） */
export interface ViralVariant {
  title: string;
  hook: string;
  script: string;
  hashtags: string[];
}

// 与后端 AnalyzeViralDto (viral-replicator.dto.ts) 对齐
export interface ViralAnalyzeParams {
  sourceUrl: string;
  platform: string;
}

// 与后端 GenerateVariantsDto 对齐：analysisId 必填，productInfo/variantCount 可选
export interface ViralGenerateParams {
  analysisId: string;
  productInfo?: string;
  variantCount?: number;
}
