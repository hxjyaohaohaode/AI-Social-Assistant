export type AiTaskStatus = 'pending' | 'submitted' | 'processing' | 'completed' | 'failed';

export type AiTaskType = 'copywriting' | 'image_generation' | 'video_generation' | 'video_pipeline';

export interface AiTask {
  id: string;
  taskType: AiTaskType;
  status: AiTaskStatus;
  inputParams: Record<string, unknown>;
  outputResult?: CopywritingResult | ImageGenerationResult | VideoGenerationResult;
  progress: number;
  cost: number;
  provider: string;
  model?: string;
  errorMessage?: string;
  createdBy: string;
  startedAt?: string;
  completedAt?: string;
  createdAt: string;
}

export interface CopywritingResult {
  content: string;
  title: string;
  platform: string;
  style: string;
  wordCount: number;
  commentGuide?: string;
}

export interface ImageGenerationResult {
  images: Array<{
    url: string;
    width: number;
    height: number;
    seed: number;
  }>;
  provider: string;
  cost: number;
}

export interface VideoGenerationResult {
  videoUrl: string;
  coverUrl: string;
  duration: number;
  resolution: string;
  provider: string;
  cost: number;
  tailFrameUrl?: string;
  segments?: number;
  currentSegment?: number;
}

export interface CopywritingParams {
  topic: string;
  platform: string;
  style: string;
  tone?: string;
  length?: number;
  keywords?: string[];
  productInfo?: string;
  referenceContent?: string;
}

export interface ImageGenerationParams {
  prompt: string;
  negativePrompt?: string;
  style?: string;
  aspectRatio?: string;
  count: number;
  seed?: number;
  generationMode?: 'text2image' | 'image2image';
  referenceImageUrls?: string[];
  imageFidelity?: number;
  optimizePrompt?: boolean;
}

export interface VideoGenerationParams {
  prompt: string;
  negativePrompt?: string;
  duration?: number;
  mode?: 'std' | 'pro';
  aspectRatio?: string;
  sound?: boolean;
  generationMode?: 'text2video' | 'image2video' | 'video2video';
  imageUrl?: string;
  imageTailUrl?: string;
  videoUrl?: string;
  videoReferType?: 'feature' | 'base';
  cfgScale?: number;
  seed?: number;
  optimizePrompt?: boolean;
  /** 帧率（fps）。可选值：24 / 30 / 60。后端透传给视频后处理。 */
  fps?: number;
  /** 输出分辨率档位。'720p' | '1080p' | '4k'。与 mode 解耦，允许 std+1080p 等组合。 */
  resolution?: '720p' | '1080p' | '4k';
  /** 字幕样式配置。后端在合成阶段烧录到视频。 */
  subtitleStyle?: SubtitleStyleParams;
  /** BGM 素材 ID（指向 assets 表的 id）。后端从 MinIO 拉取并混音。 */
  bgmAssetId?: string;
  /** 转场效果类型。仅长视频分段间生效。 */
  transition?: 'none' | 'fade' | 'slide' | 'zoom' | 'rotate';
  /** 片头素材 ID（图片或视频）。 */
  introAssetId?: string;
  /** 片尾素材 ID（图片或视频）。 */
  outroAssetId?: string;
}

export interface SubtitleStyleParams {
  /** 字体家族。如 'Noto Sans CJK SC' / 'Source Han Sans' / 'SimHei' */
  fontFamily?: string;
  /** 字号（px，基于 1080p 基准）。 */
  fontSize?: number;
  /** 字体颜色（十六进制，已灰度调和，禁止纯硬色）。 */
  color?: string;
  /** 字幕位置：底部居中 / 顶部居中 / 中间居中。 */
  position?: 'bottom' | 'top' | 'center';
  /** 描边颜色。 */
  strokeColor?: string;
  /** 描边宽度（px）。0 表示无描边。 */
  strokeWidth?: number;
  /** 背景色（带不透明度的半透明色，符合 2.3 不透明度规范）。 */
  backgroundColor?: string;
}

export interface VideoContinueParams {
  segmentIndex: number;
  totalSegments: number;
  tailFrameUrl: string;
  dto?: Partial<VideoGenerationParams>;
}

export interface AiTaskListParams {
  page?: number;
  pageSize?: number;
  taskType?: AiTaskType;
  status?: AiTaskStatus;
  startDate?: string;
  endDate?: string;
}
