import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { MixcutService } from '../../modules/topic-planner/services/mixcut.service';
import { LLMRouterService } from '../../modules/ai/services/llm-router.service';
import { KlingProvider } from '../../modules/ai/providers/kling.provider';
import { JimengProvider } from '../../modules/ai/providers/jimeng.provider';
import { TongyiWanxiangProvider } from '../../modules/ai/providers/tongyi-wanxiang.provider';
import { AssetsService } from '../../modules/assets/assets.service';
import { VideoPostProcessingService } from '../../modules/ai/services/video-postprocessing.service';
import { MIXCUT_QUEUE } from '../queue-names';
import type { MixcutSegmentPlan, MixcutVideoResult } from '../../modules/topic-planner/services/mixcut.service';

interface MixcutJobData {
  taskId: string;
  assetIds: string[];
  platform: string;
  style: string;
  count: number;
  durationMin: number;
  durationMax: number;
  topic?: string;
  bgmStyle?: string;
  captions?: string[];
}

/** 风格对应的视频生成参数 */
const STYLE_CONFIG: Record<string, { pace: string; colorTone: string; transitionStyle: string; promptPrefix: string }> = {
  fast_paced: {
    pace: '快速',
    colorTone: '高对比度明亮',
    transitionStyle: '快速切换',
    promptPrefix: '快节奏高能量短片，镜头快速切换，动感十足，',
  },
  storytelling: {
    pace: '舒缓',
    colorTone: '柔和温暖',
    transitionStyle: '淡入淡出',
    promptPrefix: '电影级叙事短片，柔和的色调，故事感画面，',
  },
  trending: {
    pace: '明快',
    colorTone: '鲜艳流行',
    transitionStyle: '卡点切换',
    promptPrefix: '热门风格短视频，吸睛画面，流行元素，',
  },
  professional: {
    pace: '稳重',
    colorTone: '清晰专业',
    transitionStyle: '简洁切换',
    promptPrefix: '商业专业风格视频，清晰质感，高端商务，',
  },
  emotional: {
    pace: '缓慢',
    colorTone: '暖色柔光',
    transitionStyle: '柔和过渡',
    promptPrefix: '情感共鸣短片，温暖色调，感人画面，',
  },
};

/** 平台对应的视频比例 */
const PLATFORM_ASPECT_RATIO: Record<string, string> = {
  douyin: '9:16',
  xiaohongshu: '3:4',
  wechat_channel: '16:9',
};

@Processor(MIXCUT_QUEUE)
export class MixcutProcessor extends WorkerHost {
  private readonly logger = new Logger(MixcutProcessor.name);

  constructor(
    private readonly mixcutService: MixcutService,
    private readonly llmRouter: LLMRouterService,
    private readonly klingProvider: KlingProvider,
    private readonly jimengProvider: JimengProvider,
    private readonly tongyiProvider: TongyiWanxiangProvider,
    private readonly assetsService: AssetsService,
    private readonly videoPostProcessingService: VideoPostProcessingService,
  ) {
    super();
  }

  async process(job: Job<MixcutJobData>): Promise<Record<string, unknown>> {
    const { taskId, assetIds, platform, style, count, durationMin, durationMax, topic, bgmStyle, captions } = job.data;

    this.logger.log(`开始处理混剪任务: ${taskId}，素材数=${assetIds.length}，目标平台=${platform}`);

    try {
      // 标记为处理中
      await this.mixcutService.updateProgress(taskId, 5, 'processing');

      // ==== 步骤1：分析素材内容（用 LLM） ====
      const assetInfos = await this.analyzeAssets(assetIds);
      await this.mixcutService.updateProgress(taskId, 15);

      // ==== 步骤2：生成分镜脚本 ====
      const styleCfg = STYLE_CONFIG[style] || STYLE_CONFIG['fast_paced'];
      const aspectRatio = PLATFORM_ASPECT_RATIO[platform] || '9:16';
      const segmentPlans = await this.generateSegmentPlan(
        assetInfos, styleCfg, topic, count, durationMin, durationMax, captions,
      );
      await this.mixcutService.updateProgress(taskId, 30);
      this.logger.log(`分镜脚本生成完成: ${taskId}，共${segmentPlans.length}个片段`);

      // ==== 步骤3：逐段生成/处理视频 ====
      const videos: MixcutVideoResult[] = [];
      const totalSegments = Math.min(segmentPlans.length, count);
      const segmentsPerVideo = Math.max(1, Math.floor(segmentPlans.length / count));

      for (let v = 0; v < count; v++) {
        const videoSegments = segmentPlans.slice(
          v * segmentsPerVideo,
          Math.min((v + 1) * segmentsPerVideo, segmentPlans.length),
        );

        if (videoSegments.length === 0) break;

        // 为每个片段生成 AI 视频
        const segmentResults: Array<{ videoUrl: string; coverUrl?: string; duration: number }> = [];

        for (let s = 0; s < videoSegments.length; s++) {
          const seg = videoSegments[s];
          try {
            const promptWithStyle = `${styleCfg.promptPrefix}${seg.prompt}，比例${aspectRatio}`;
            const result = await this.generateVideoSegment(promptWithStyle, seg.duration, aspectRatio, platform);
            segmentResults.push(result);
          } catch (err) {
            this.logger.warn(`片段 ${s} 生成失败，使用默认占位: ${(err as Error).message}`);
            segmentResults.push({
              videoUrl: assetInfos[0]?.url || '',
              duration: seg.duration,
            });
          }
        }

        // 拼接所有片段为一个完整视频（调用 FFmpeg concat）
        // 设计意图：原实现只取首段 videoUrl，导致多片段混剪结果丢失。
        // 修复后收集所有有效片段调用 concatVideos 真实拼接，拼接失败降级首段。
        const validSegments = segmentResults.filter((r) => r.videoUrl);
        if (validSegments.length === 0) {
          this.logger.warn(`任务 ${taskId} 视频 #${v + 1} 无有效片段，跳过`);
          continue;
        }

        let finalVideoUrl: string;
        let finalCoverUrl: string | undefined;

        if (validSegments.length === 1) {
          // 单段无需拼接，直接使用
          finalVideoUrl = validSegments[0].videoUrl;
          finalCoverUrl = validSegments[0].coverUrl;
        } else {
          // 多段调用 FFmpeg concat 拼接
          try {
            const concatResult = await this.videoPostProcessingService.concatVideos(
              validSegments.map((s) => ({ url: s.videoUrl, duration: s.duration })),
              'mp4',
            );
            finalVideoUrl = concatResult.outputUrl;
            finalCoverUrl = validSegments[0].coverUrl;
            this.logger.log(
              `视频 #${v + 1} 拼接完成: ${finalVideoUrl}, 耗时=${concatResult.processingTime}ms`,
            );
          } catch (concatErr) {
            // 拼接失败降级：使用首段并记录日志，保证任务不中断
            this.logger.warn(
              `视频 #${v + 1} FFmpeg 拼接失败，降级使用首段: ${(concatErr as Error).message}`,
            );
            finalVideoUrl = validSegments[0].videoUrl;
            finalCoverUrl = validSegments[0].coverUrl;
          }
        }

        const videoResult: MixcutVideoResult = {
          id: `${taskId}_v${v}`,
          videoUrl: finalVideoUrl,
          coverUrl: finalCoverUrl || '',
          duration: segmentResults.reduce((sum, r) => sum + r.duration, 0),
          title: topic ? `${topic} - 混剪#${v + 1}` : `混剪视频 #${v + 1}`,
          description: `AI智能混剪 - ${style}风格 - ${platform}`,
          sourceAssetIds: assetIds,
          generationType: 'ai_generated',
        };
        videos.push(videoResult);

        // 更新进度
        const progress = 30 + Math.floor(((v + 1) / count) * 60);
        await this.mixcutService.updateProgress(taskId, progress);
      }

      // ==== 步骤4：保存结果 ====
      await this.mixcutService.saveResult(taskId, {
        videos,
        segmentPlan: segmentPlans,
        generatedCount: videos.length,
        totalDuration: videos.reduce((sum, v) => sum + v.duration, 0),
      });

      this.logger.log(`混剪任务完成: ${taskId}，成功生成${videos.length}个视频`);
      return {
        taskId,
        status: 'completed',
        videoCount: videos.length,
      };
    } catch (error) {
      this.logger.error(`混剪任务处理异常: ${taskId}，${(error as Error).message}`, (error as Error).stack);
      await this.mixcutService.markFailed(taskId, (error as Error).message);
      return {
        taskId,
        status: 'failed',
        error: (error as Error).message,
      };
    }
  }

  /** 分析素材内容 */
  private async analyzeAssets(assetIds: string[]): Promise<Array<{ id: string; url: string; type: string; description: string }>> {
    const infos: Array<{ id: string; url: string; type: string; description: string }> = [];

    for (const assetId of assetIds) {
      try {
        const asset = await this.assetsService.getAssetById(assetId);
        if (!asset) continue;

        // 用 LLM 分析素材内容（基于文件名和元信息推断）
        const analysisPrompt = `你是一个视频素材分析专家。请用一句话描述以下素材的视觉内容和适用场景：
- 素材名称：${asset.fileName || assetId}
- 素材类型：${asset.mimeType || '未知'}
- 素材标签：${(asset.tags || []).join(', ') || '无'}

请只返回一句简洁的中文描述（20字以内）。`;

        let description = '';
        try {
          const result = await this.llmRouter.chat(analysisPrompt, {
            tier: 'flash',
            temperature: 0.3,
            maxTokens: 100,
          });
          description = result.content.trim();
        } catch {
          description = asset.fileName || '视频素材';
        }

        infos.push({
          id: assetId,
          url: asset.url || '',
          type: asset.mimeType || 'video',
          description,
        });
      } catch (err) {
        this.logger.warn(`素材分析失败: ${assetId}，${(err as Error).message}`);
        infos.push({ id: assetId, url: '', type: 'unknown', description: '未知素材' });
      }
    }

    return infos;
  }

  /** 生成分镜脚本 */
  private async generateSegmentPlan(
    assets: Array<{ id: string; url: string; type: string; description: string }>,
    styleCfg: { pace: string; colorTone: string; transitionStyle: string; promptPrefix: string },
    topic: string | undefined,
    count: number,
    durationMin: number,
    durationMax: number,
    captions?: string[],
  ): Promise<MixcutSegmentPlan[]> {
    const assetDescriptions = assets.map((a, i) => `素材${i + 1}：${a.description}`).join('\n');
    const avgDuration = Math.floor((durationMin + durationMax) / 2 / Math.max(count, 1));

    const planPrompt = `你是一个专业短视频导演。请根据以下信息生成混剪分镜脚本：

**主题**：${topic || '通用混剪'}
**风格**：${styleCfg.pace}节奏，${styleCfg.colorTone}色调，${styleCfg.transitionStyle}转场
**可用素材**：
${assetDescriptions}
**每个片段时长**：约${avgDuration}秒
**片段数量**：${Math.max(count, 3)}个
${captions?.length ? `**字幕内容**：${captions.join(' / ')}` : ''}

请输出 JSON 数组格式（只返回JSON，不要其他文字），每个元素：
{
  "segmentIndex": 序号(从0开始),
  "assetIds": ["选用的素材ID（从可用素材中选1-3个）"],
  "transition": "cut/fade/slide/zoom/overlap",
  "duration": 时长(秒),
  "prompt": "AI视频生成提示词（中文，描述这个片段应该呈现的画面）",
  "caption": "字幕文本（可选，不超过15字）"
}`;

    try {
      const result = await this.llmRouter.chat(planPrompt, {
        tier: 'pro',
        temperature: 0.7,
        maxTokens: 4096,
      });

      // 尝试解析 JSON
      const content = result.content.trim();
      const jsonMatch = content.match(/\[[\s\S]*\]/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as MixcutSegmentPlan[];
        return parsed.map((seg, i) => ({
          ...seg,
          segmentIndex: i,
          assetIds: seg.assetIds?.length ? seg.assetIds : [assets[i % assets.length]?.id].filter(Boolean),
          transition: seg.transition || 'cut',
          duration: seg.duration || avgDuration,
          prompt: seg.prompt || `${styleCfg.promptPrefix}精彩画面`,
        }));
      }
    } catch (err) {
      this.logger.warn(`分镜脚本 JSON 解析失败，使用默认方案: ${(err as Error).message}`);
    }

    // 降级：生成默认分镜
    return assets.slice(0, Math.min(count, assets.length)).map((asset, i) => ({
      segmentIndex: i,
      assetIds: [asset.id],
      transition: 'cut' as const,
      duration: avgDuration,
      prompt: `${styleCfg.promptPrefix}${asset.description}`,
      caption: captions?.[i] || undefined,
    }));
  }

  /** 使用 AI 生成单个视频片段 */
  private async generateVideoSegment(
    prompt: string,
    duration: number,
    aspectRatio: string,
    platform: string,
  ): Promise<{ videoUrl: string; coverUrl?: string; duration: number }> {
    // 策略1：优先使用 Kling（可灵）生成视频
    if (this.klingProvider.isAvailable()) {
      try {
        const result = await this.klingProvider.submitVideoTask({
          prompt,
          duration: Math.min(duration, 15), // Kling 单次最长15秒
          mode: duration > 10 ? 'pro' : 'std',
          aspectRatio,
          sound: false,
        });
        return {
          videoUrl: result.output?.videoUrl as string || '',
          coverUrl: result.output?.coverUrl as string || undefined,
          duration: Math.min(duration, 15),
        };
      } catch (err) {
        this.logger.warn(`Kling 视频生成失败，降级到通义: ${(err as Error).message}`);
      }
    }

    // 策略2：降级到通义万相生成图片（作为视频封面/帧）
    if (this.tongyiProvider.isAvailable()) {
      try {
        const imageResult = await this.tongyiProvider.generateImage(prompt, {
          size: aspectRatio === '9:16' ? 'portrait_16_9' : aspectRatio === '3:4' ? 'portrait_4_3' : 'landscape_16_9',
          n: 1,
        });
        if (imageResult.urls.length > 0) {
          // 返回静态图片作为视频占位（后续可用 FFmpeg 合成）
          return {
            videoUrl: imageResult.urls[0],
            coverUrl: imageResult.urls[0],
            duration,
          };
        }
      } catch (err) {
        this.logger.warn(`通义图片生成也失败了: ${(err as Error).message}`);
      }
    }

    // 策略3：降级到即梦
    if (this.jimengProvider.isAvailable()) {
      try {
        const jimengResult = await this.jimengProvider.generateImage({
          prompt,
          width: 720,
          height: aspectRatio === '9:16' ? 1280 : 720,
        });
        if (jimengResult.imageUrls && jimengResult.imageUrls.length > 0) {
          return {
            videoUrl: jimengResult.imageUrls[0] || '',
            duration,
          };
        }
      } catch (err) {
        this.logger.warn(`即梦生成也失败了: ${(err as Error).message}`);
      }
    }

    throw new Error('所有视频生成 Provider 均不可用或调用失败');
  }
}
