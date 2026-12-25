import { Injectable, Logger } from '@nestjs/common';
import { KlingProvider } from '../providers/kling.provider';
import { MiMoProvider } from '../providers/mimo.provider';
import { VideoGenerationDto } from '../dto/video-generation.dto';

interface VideoSegment {
  taskId: string;
  prompt: string;
  status: 'submitted' | 'processing' | 'completed' | 'failed';
  videoUrl?: string;
  tailFrameUrl?: string;
}

@Injectable()
export class VideoGenerationService {
  private readonly logger = new Logger(VideoGenerationService.name);

  constructor(
    private readonly klingProvider: KlingProvider,
    private readonly mimoProvider: MiMoProvider,
  ) {}

  async generate(
    dto: VideoGenerationDto,
  ): Promise<{ taskId: string; status: string; provider: string; segments?: number; optimizedPrompt?: string }> {
    try {
      if (!this.klingProvider.isAvailable()) {
        throw new Error('可灵Kling Provider不可用，请先在系统设置>API密钥中配置Kling Key');
      }

      let optimizedPrompt = dto.prompt;
      let segments: string[] | undefined;

      if (dto.optimizePrompt && this.mimoProvider.isAvailable()) {
        try {
          const imageUrls: string[] = [];
          if (dto.imageUrl) imageUrls.push(dto.imageUrl);
          if (dto.imageTailUrl) imageUrls.push(dto.imageTailUrl);

          const result = await this.mimoProvider.optimizePrompt(
            dto.prompt,
            'video',
            imageUrls.length > 0 ? imageUrls : undefined,
            dto.duration,
          );
          optimizedPrompt = result.optimizedPrompt;
          segments = result.segments;
          this.logger.log(`提示词优化完成，${segments ? `拆分为${segments.length}段` : '未拆分'}`);
        } catch (err) {
          this.logger.warn(`提示词优化失败，使用原始提示词: ${(err as Error).message}`);
        }
      }

      const targetDuration = dto.duration || 10;
      const isLongVideo = targetDuration > 15;

      if (isLongVideo) {
        return this.generateLongVideo(dto, optimizedPrompt, segments);
      }

      return this.generateSingleVideo(dto, optimizedPrompt);
    } catch (error) {
      this.logger.error(`视频生成失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  private async generateSingleVideo(
    dto: VideoGenerationDto,
    prompt: string,
  ): Promise<{ taskId: string; status: string; provider: string; optimizedPrompt?: string }> {
    const result = await this.klingProvider.submitVideoTask({
      prompt,
      negativePrompt: dto.negativePrompt,
      duration: Math.min(dto.duration || 10, 15),
      mode: dto.mode || 'std',
      aspectRatio: dto.aspectRatio || '9:16',
      sound: dto.sound,
      cfgScale: dto.cfgScale,
      seed: dto.seed,
      imageUrl: dto.imageUrl,
      imageTailUrl: dto.imageTailUrl,
      videoUrl: dto.videoUrl,
      videoReferType: dto.videoReferType,
    });

    return {
      taskId: result.taskId,
      status: result.status,
      provider: 'kling',
      optimizedPrompt: prompt !== dto.prompt ? prompt : undefined,
    };
  }

  private async generateLongVideo(
    dto: VideoGenerationDto,
    optimizedPrompt: string,
    promptSegments?: string[],
  ): Promise<{ taskId: string; status: string; provider: string; segments: number; optimizedPrompt?: string }> {
    const targetDuration = dto.duration || 60;
    const segmentDuration = 10;
    const totalSegments = Math.ceil(targetDuration / segmentDuration);

    const firstSegmentPrompt = promptSegments && promptSegments.length > 0
      ? promptSegments[0]
      : optimizedPrompt;

    const firstResult = await this.klingProvider.submitVideoTask({
      prompt: firstSegmentPrompt,
      negativePrompt: dto.negativePrompt,
      duration: segmentDuration,
      mode: dto.mode || 'std',
      aspectRatio: dto.aspectRatio || '9:16',
      sound: dto.sound,
      cfgScale: dto.cfgScale,
      imageUrl: dto.imageUrl,
    });

    this.logger.log(`长视频第1/${totalSegments}段已提交，taskId: ${firstResult.taskId}`);

    return {
      taskId: firstResult.taskId,
      status: 'submitted',
      provider: 'kling',
      segments: totalSegments,
      optimizedPrompt: optimizedPrompt !== dto.prompt ? optimizedPrompt : undefined,
    };
  }

  async continueLongVideo(
    parentTaskId: string,
    segmentIndex: number,
    totalSegments: number,
    tailFrameUrl: string,
    promptSegments?: string[],
    basePrompt?: string,
    dto?: Partial<VideoGenerationDto>,
  ): Promise<{ taskId: string; status: string; provider: string }> {
    const segmentPrompt = promptSegments && segmentIndex < promptSegments.length
      ? promptSegments[segmentIndex]
      : basePrompt || '';

    const result = await this.klingProvider.submitVideoTask({
      prompt: segmentPrompt,
      negativePrompt: dto?.negativePrompt,
      duration: 10,
      mode: dto?.mode || 'std',
      aspectRatio: dto?.aspectRatio || '9:16',
      cfgScale: dto?.cfgScale,
      imageUrl: tailFrameUrl,
    });

    this.logger.log(`长视频第${segmentIndex + 1}/${totalSegments}段已提交，taskId: ${result.taskId}`);

    return {
      taskId: result.taskId,
      status: 'submitted',
      provider: 'kling',
    };
  }

  async getTaskStatus(taskId: string): Promise<Record<string, unknown>> {
    try {
      const result = await this.klingProvider.pollTask(taskId, 'video');
      return {
        taskId: result.taskId,
        status: result.status,
        output: result.output,
      };
    } catch (error) {
      this.logger.error(`查询视频任务状态失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }
}
