import { Injectable, Logger } from '@nestjs/common';
import { CopywritingService } from './copywriting.service';
import { ImageGenerationService } from './image-generation.service';
import { VideoGenerationService } from './video-generation.service';
import { TtsService } from './tts.service';
import { LLMRouterService } from './llm-router.service';
import { VideoPostProcessingService } from './video-postprocessing.service';

export interface VideoPipelineOptions {
  /** 视频主题 */
  topic: string;
  /** 目标平台 */
  platform: 'douyin' | 'xiaohongshu' | 'wechat_channel';
  /** 视频风格 */
  style?: string;
  /** 视频时长（秒） */
  targetDuration?: number;
  /** 是否自动生成 BGM */
  enableBgm?: boolean;
  /** BGM 风格 */
  bgmStyle?: string;
  /** TTS 音色 */
  ttsVoice?: string;
  /** 图片生成模型 */
  imageModel?: string;
  /** 视频生成模型 */
  videoModel?: string;
  /** 文案调性 */
  tone?: string;
  /** 产品信息（可选，用于营销视频） */
  productInfo?: string;
  /** 参考内容（可选） */
  referenceContent?: string;
  /** 关键词 */
  keywords?: string[];
  /** 生成变体数 */
  variantCount?: number;
  /** 分镜数量（用户可控，默认按旁白条数自适应） */
  nScenes?: number;
}

export interface VideoPipelineStep {
  name: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  startedAt?: Date;
  completedAt?: Date;
  result?: Record<string, unknown>;
  error?: string;
}

export interface VideoPipelineResult {
  taskId: string;
  status: 'completed' | 'failed';
  /** 生成的视频列表 */
  videos: Array<{
    title: string;
    description: string;
    /**
     * P1 修复：仅在拿到真实可播放 URL 时才有值。
     * 禁止以 kling:// 伪协议或首帧图 URL 冒充视频地址（原实现两者皆用）。
     * 视频生成是异步任务，真实 URL 由调用方携带 videoTaskId 轮询 getTaskStatus 获取。
     */
    videoUrl?: string;
    coverUrl: string;
    duration: number;
    /** 对应的文案 */
    script: string;
    /** 字幕 */
    subtitles?: Array<{ text: string; start: number; end: number }>;
    /** 分镜信息 */
    storyboard?: Array<{
      segmentIndex: number;
      narration: string;
      imagePrompt: string;
      imageUrl?: string;
      videoUrl?: string;
      audioUrl?: string;
      duration: number;
    }>;
    /**
     * P1：落库/上报用的真实视频任务状态
     * - submitted：异步任务已提交，videoTaskId 可用于后续查询
     * - failed：提交失败或未返回 taskId
     */
    videoStatus: 'submitted' | 'failed';
    /** 异步视频任务 ID（submitted 时存在） */
    videoTaskId?: string;
    /** 视频生成 Provider（submitted 时存在） */
    videoProvider?: string;
  }>;
  /** 各步骤执行详情 */
  steps: VideoPipelineStep[];
  /** 总耗时（毫秒） */
  totalTime: number;
}

@Injectable()
export class VideoPipelineService {
  private readonly logger = new Logger(VideoPipelineService.name);

  constructor(
    private readonly copywritingService: CopywritingService,
    private readonly imageGenerationService: ImageGenerationService,
    private readonly videoGenerationService: VideoGenerationService,
    private readonly ttsService: TtsService,
    private readonly llmRouter: LLMRouterService,
    private readonly videoPostProcessing: VideoPostProcessingService,
  ) { }

  /**
   * 全自动视频生成 Pipeline
   * 对标 Pixelle-Video：文案 → 分镜 → 生成 → TTS → 合成 → 后处理
   */
  async generate(options: VideoPipelineOptions): Promise<VideoPipelineResult> {
    const taskId = `pipeline_${Date.now()}`;
    const startTime = Date.now();
    const steps: VideoPipelineStep[] = [];
    const platform = options.platform || 'douyin';
    const targetDuration = options.targetDuration || 30;
    const variantCount = options.variantCount || 1;

    this.logger.log(`Pipeline 启动: taskId=${taskId}, topic="${options.topic}", platform=${platform}`);

    try {
      // ===== 步骤1：AI 文案生成 =====
      steps.push({ name: 'copywriting', status: 'running', startedAt: new Date() });
      this.logger.log(`[${taskId}] 步骤1: 生成文案...`);

      const copywritingResult = await this.copywritingService.generate({
        platform,
        topic: options.topic,
        style: options.style || 'trending',
        tone: options.tone || 'professional',
        keywords: options.keywords || [],
        productInfo: options.productInfo,
        referenceContent: options.referenceContent,
        variantCount,
      });

      const scripts: Array<{
        title: string;
        description: string;
        narrations: string[];
        hashtags: string[];
      }> = [];

      if (variantCount === 1) {
        scripts.push({
          title: (copywritingResult.title as string) || options.topic,
          description: (copywritingResult.description as string) || '',
          narrations: (copywritingResult.narrations as string[]) || [options.topic],
          hashtags: (copywritingResult.hashtags as string[]) || [],
        });
      } else {
        const variants = (copywritingResult as unknown as { variants: Record<string, unknown>[] }).variants || [];
        variants.forEach((v) => {
          scripts.push({
            title: (v.title as string) || options.topic,
            description: (v.description as string) || '',
            narrations: (v.narrations as string[]) || [options.topic],
            hashtags: (v.hashtags as string[]) || [],
          });
        });
      }

      steps[steps.length - 1].status = 'completed';
      steps[steps.length - 1].completedAt = new Date();
      steps[steps.length - 1].result = { scriptCount: scripts.length };
      this.logger.log(`[${taskId}] 步骤1完成: 生成${scripts.length}段文案`);

      // ===== 步骤2：分镜规划（LLM 分析） =====
      steps.push({ name: 'storyboard-planning', status: 'running', startedAt: new Date() });
      this.logger.log(`[${taskId}] 步骤2: 分镜规划...`);

      const allStoryboards: Array<
        Array<{
          segmentIndex: number;
          narration: string;
          imagePrompt: string;
          estimatedDuration: number;
        }>
      > = [];

      for (const script of scripts) {
        const storyboard = await this.planStoryboard(
          script,
          platform,
          targetDuration,
          options.style || 'trending',
        );
        allStoryboards.push(storyboard);
      }

      steps[steps.length - 1].status = 'completed';
      steps[steps.length - 1].completedAt = new Date();
      steps[steps.length - 1].result = {
        totalSegments: allStoryboards.reduce((sum, s) => sum + s.length, 0),
      };
      this.logger.log(`[${taskId}] 步骤2完成: 共${allStoryboards.reduce((sum, s) => sum + s.length, 0)}个分镜`);

      // ===== 步骤3：并行生成图片/视频 + TTS =====
      steps.push({ name: 'content-generation', status: 'running', startedAt: new Date() });
      this.logger.log(`[${taskId}] 步骤3: 生成视觉内容和语音...`);

      const videos: VideoPipelineResult['videos'] = [];

      for (let v = 0; v < scripts.length; v++) {
        const script = scripts[v];
        const storyboard = allStoryboards[v] || [];
        const enrichedStoryboard: VideoPipelineResult['videos'][0]['storyboard'] = [];

        // 逐段生成图片和语音
        for (const seg of storyboard) {
          try {
            // 生成图片
            let imageUrl = '';
            try {
              const imageResult = await this.imageGenerationService.generate({
                prompt: seg.imagePrompt,
                platform,
                style: options.style,
                model: options.imageModel,
              });
              imageUrl = (imageResult.url as string) || (imageResult.imageUrl as string) || '';
            } catch (err) {
              this.logger.warn(`图片生成失败: ${(err as Error).message}`);
            }

            // 生成语音
            let audioUrl = '';
            let subtitles: Array<{ text: string; start: number; end: number }> | undefined;
            try {
              const ttsResult = await this.ttsService.synthesize({
                text: seg.narration,
                engine: 'edge',
                voice: options.ttsVoice || 'zh-CN-female',
              });
              audioUrl = ttsResult.audioUrl;
              subtitles = ttsResult.subtitles;
            } catch (err) {
              this.logger.warn(`TTS 合成失败: ${(err as Error).message}`);
            }

            enrichedStoryboard.push({
              segmentIndex: seg.segmentIndex,
              narration: seg.narration,
              imagePrompt: seg.imagePrompt,
              imageUrl,
              audioUrl,
              duration: seg.estimatedDuration,
            });
          } catch (err) {
            this.logger.warn(`片段 ${seg.segmentIndex} 生成失败: ${(err as Error).message}`);
          }
        }

        // 尝试用 Kling 提交完整视频合成任务（异步）
        // P1 修复（原 :256/:264）：不再用 kling:// 伪协议或首帧图 URL 冒充 videoUrl。
        // 返回真实状态 submitted/failed，videoUrl 保持 undefined，
        // 由调用方携带 videoTaskId 轮询 videoGenerationService.getTaskStatus 获取真实 URL 后落库。
        let finalVideoUrl: string | undefined = undefined;
        let finalCoverUrl = '';
        let videoStatus: 'submitted' | 'failed' = 'failed';
        let videoTaskId: string | undefined;
        let videoProvider: string | undefined;
        try {
          const fullPrompt = enrichedStoryboard
            .map((s) => s.imagePrompt)
            .join('；然后');
          const videoResult = await this.videoGenerationService.generate({
            prompt: fullPrompt,
            platform,
            duration: targetDuration,
            aspectRatio: platform === 'douyin' ? '9:16' : platform === 'xiaohongshu' ? '3:4' : '16:9',
            optimizePrompt: true,
          });
          if (videoResult?.taskId && videoResult.status === 'submitted') {
            videoStatus = 'submitted';
            videoTaskId = videoResult.taskId;
            videoProvider = videoResult.provider;
          } else {
            videoStatus = 'failed';
          }
        } catch (err) {
          this.logger.warn(`视频合成失败: ${(err as Error).message}`);
          videoStatus = 'failed';
        }

        videos.push({
          title: script.title,
          description: script.description,
          // 无真实 URL 时保持 undefined，禁止以首帧图冒充视频
          videoUrl: finalVideoUrl,
          coverUrl: finalCoverUrl || enrichedStoryboard[0]?.imageUrl || '',
          duration: enrichedStoryboard.reduce((sum, s) => sum + s.duration, 0),
          script: script.narrations.join('\n'),
          subtitles: enrichedStoryboard.flatMap((s) => {
            // 针对每个片段生成简单字幕
            return [{ text: s.narration, start: 0, end: s.duration }];
          }),
          storyboard: enrichedStoryboard,
          videoStatus,
          ...(videoTaskId ? { videoTaskId } : {}),
          ...(videoProvider ? { videoProvider } : {}),
        });
      }

      steps[steps.length - 1].status = 'completed';
      steps[steps.length - 1].completedAt = new Date();
      steps[steps.length - 1].result = { generatedVideos: videos.length };
      this.logger.log(`[${taskId}] 步骤3完成: 生成${videos.length}个视频`);

      const totalTime = Date.now() - startTime;
      this.logger.log(`Pipeline 完成: taskId=${taskId}, 总耗时=${totalTime}ms`);

      return {
        taskId,
        status: 'completed',
        videos,
        steps,
        totalTime,
      };
    } catch (error) {
      this.logger.error(`Pipeline 失败: ${taskId}, ${(error as Error).message}`, (error as Error).stack);

      if (steps.length > 0) {
        const currentStep = steps[steps.length - 1];
        currentStep.status = 'failed';
        currentStep.error = (error as Error).message;
        currentStep.completedAt = new Date();
      }

      return {
        taskId,
        status: 'failed',
        videos: [],
        steps,
        totalTime: Date.now() - startTime,
      };
    }
  }

  /**
   * 快捷视频生成（文案 → 配图 → 语音 → 合成，全自动）
   * 最小化配置，对标 Pixelle-Video "输入主题 → 一键生成视频"
   */
  async quickGenerate(topic: string, platform: string = 'douyin'): Promise<VideoPipelineResult> {
    return this.generate({
      topic,
      platform: platform as 'douyin' | 'xiaohongshu' | 'wechat_channel',
      style: 'trending',
      targetDuration: 30,
      enableBgm: true,
      variantCount: 1,
    });
  }

  // ==================== 辅助方法 ====================

  /** 使用 LLM 规划分镜脚本 */
  private async planStoryboard(
    script: { title: string; description: string; narrations: string[] },
    platform: string,
    targetDuration: number,
    style: string,
    nScenes?: number,
  ): Promise<
    Array<{
      segmentIndex: number;
      narration: string;
      imagePrompt: string;
      estimatedDuration: number;
    }>
  > {
    const narrationText = script.narrations.join('\n');
    // 分镜数量：用户指定时优先使用（限制 1-10），否则按旁白条数自适应
    const segCount = nScenes
      ? Math.max(1, Math.min(nScenes, 10))
      : Math.max(3, Math.min(script.narrations.length, 10));
    const avgDuration = Math.ceil(targetDuration / segCount);

    const plannerPrompt = `你是专业短视频导演。请为以下文案规划分镜脚本：

**文案内容**：
${narrationText}

**要求**：
- 分为${segCount}个镜头片段
- 每个片段约${avgDuration}秒
- 目标平台：${platform}（${platform === 'douyin' ? '竖屏9:16' : platform === 'xiaohongshu' ? '竖屏3:4' : '横屏16:9'}）
- 风格：${style}

请输出 JSON 数组格式（只返回 JSON），每个元素包含：
{
  "segmentIndex": 序号(从0开始),
  "narration": "该片段对应的旁白文本（从原文案中截取1-2句）",
  "imagePrompt": "AI图片生成提示词（中文，30字以内，描述画面内容）",
  "estimatedDuration": 估算时长（秒）
}`;

    try {
      const result = await this.llmRouter.chat(plannerPrompt, {
        tier: 'pro',
        temperature: 0.6,
        maxTokens: 4096,
      });

      const content = result.content.trim();
      const jsonMatch = content.match(/\[[\s\S]*\]/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((item: Record<string, unknown>, i: number) => ({
            segmentIndex: i,
            narration: (item.narration as string) || '',
            imagePrompt: (item.imagePrompt as string) || '',
            estimatedDuration: (item.estimatedDuration as number) || avgDuration,
          }));
        }
      }
    } catch (err) {
      this.logger.warn(`分镜规划 JSON 解析失败: ${(err as Error).message}`);
    }

    // 降级：按句号分句
    const sentences = narrationText.split(/[。！？\n]+/).filter(Boolean);
    return sentences.slice(0, segCount).map((s, i) => ({
      segmentIndex: i,
      narration: s.trim(),
      imagePrompt: `${script.title} - ${s.trim().substring(0, 20)}`,
      estimatedDuration: avgDuration,
    }));
  }
}
