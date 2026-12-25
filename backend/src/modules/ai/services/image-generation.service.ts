import { Injectable, Logger } from '@nestjs/common';
import { KlingProvider } from '../providers/kling.provider';
import { TongyiWanxiangProvider } from '../providers/tongyi-wanxiang.provider';
import { JimengProvider } from '../providers/jimeng.provider';
import { MiMoProvider } from '../providers/mimo.provider';
import { ImageGenerationDto } from '../dto/image-generation.dto';

@Injectable()
export class ImageGenerationService {
  private readonly logger = new Logger(ImageGenerationService.name);

  constructor(
    private readonly klingProvider: KlingProvider,
    private readonly tongyiProvider: TongyiWanxiangProvider,
    private readonly jimengProvider: JimengProvider,
    private readonly mimoProvider: MiMoProvider,
  ) { }

  async generate(
    dto: ImageGenerationDto,
  ): Promise<{ taskId: string; status: string; provider: string; optimizedPrompt?: string; url?: string; imageUrl?: string }> {
    try {
      let optimizedPrompt = dto.prompt;

      if (dto.optimizePrompt && this.mimoProvider.isAvailable()) {
        try {
          const result = await this.mimoProvider.optimizePrompt(
            dto.prompt,
            'image',
            dto.referenceImageUrls,
          );
          optimizedPrompt = result.optimizedPrompt;
          this.logger.log('图片提示词优化完成');
        } catch (err) {
          this.logger.warn(`图片提示词优化失败，使用原始提示词: ${(err as Error).message}`);
        }
      }

      const isImageToImage = dto.generationMode === 'image2image' ||
        (dto.referenceImageUrls && dto.referenceImageUrls.length > 0);

      if (isImageToImage && this.jimengProvider.isAvailable()) {
        return this.generateWithJimeng(dto, optimizedPrompt);
      }

      if (this.klingProvider.isAvailable()) {
        return this.generateWithKling(dto, optimizedPrompt);
      }

      if (this.tongyiProvider.isAvailable()) {
        return this.generateWithTongyi(dto, optimizedPrompt);
      }

      if (this.jimengProvider.isAvailable()) {
        return this.generateWithJimeng(dto, optimizedPrompt);
      }

      throw new Error('没有可用的图片生成Provider，请在系统设置>API密钥中配置Kling、即梦或通义万相Key');
    } catch (error) {
      this.logger.error(`图片生成失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  private async generateWithKling(
    dto: ImageGenerationDto,
    prompt: string,
  ): Promise<{ taskId: string; status: string; provider: string; optimizedPrompt?: string }> {
    const result = await this.klingProvider.submitImageTask({
      prompt,
      negativePrompt: dto.negativePrompt,
      aspectRatio: dto.aspectRatio || '1:1',
      style: dto.style,
      seed: dto.seed,
      imageUrl: dto.referenceImageUrls?.[0],
      imageFidelity: dto.imageFidelity,
    });

    return {
      taskId: result.taskId,
      status: result.status,
      provider: 'kling',
      optimizedPrompt: prompt !== dto.prompt ? prompt : undefined,
    };
  }

  private async generateWithJimeng(
    dto: ImageGenerationDto,
    prompt: string,
  ): Promise<{ taskId: string; status: string; provider: string; optimizedPrompt?: string }> {
    const sizeMap: Record<string, { width: number; height: number }> = {
      '1:1': { width: 1024, height: 1024 },
      '16:9': { width: 1920, height: 1080 },
      '9:16': { width: 1080, height: 1920 },
      '4:3': { width: 1440, height: 1080 },
      '3:4': { width: 1080, height: 1440 },
      '3:2': { width: 1536, height: 1024 },
      '2:3': { width: 1024, height: 1536 },
    };
    const size = sizeMap[dto.aspectRatio || '1:1'] || sizeMap['1:1'];

    const result = await this.jimengProvider.generateImage({
      prompt,
      imageUrls: dto.referenceImageUrls,
      width: size.width,
      height: size.height,
      scale: dto.imageFidelity,
      seed: dto.seed,
    });

    return {
      taskId: result.taskId,
      status: result.status,
      provider: 'jimeng',
      optimizedPrompt: prompt !== dto.prompt ? prompt : undefined,
    };
  }

  /**
   * 通义万相生图（P1 修复"假成功"）：
   * 原实现提交任务后忽略响应，伪造 taskId=`tongyi_${Date.now()}`、status='completed'，
   * 调用方据此认为图片已生成。现改为返回真实的异步 task_id 与 status='submitted'，
   * 图片 URL 需调用方通过 getTaskStatus 轮询 queryTask 获得。
   */
  private async generateWithTongyi(
    dto: ImageGenerationDto,
    prompt: string,
  ): Promise<{ taskId: string; status: string; provider: string; optimizedPrompt?: string }> {
    // aspectRatio 字符串映射到 ImageOptions.size 枚举
    const aspectToImageOption: Record<string, 'square' | 'portrait_4_3' | 'landscape_4_3' | 'portrait_16_9' | 'landscape_16_9'> = {
      '1:1': 'square',
      '3:4': 'portrait_4_3',
      '4:3': 'landscape_4_3',
      '9:16': 'portrait_16_9',
      '16:9': 'landscape_16_9',
    };
    const sizeOption = aspectToImageOption[dto.aspectRatio || '1:1'] || 'square';

    const { taskId } = await this.tongyiProvider.submitAsyncImageTask(prompt, {
      size: sizeOption,
      n: dto.count || 1,
      negativePrompt: dto.negativePrompt,
    });

    return {
      taskId,
      status: 'submitted',
      provider: 'tongyi_wanxiang',
      optimizedPrompt: prompt !== dto.prompt ? prompt : undefined,
    };
  }

  async getTaskStatus(taskId: string, provider: string): Promise<Record<string, unknown>> {
    try {
      if (provider === 'kling') {
        const result = await this.klingProvider.pollTask(taskId, 'image');
        return { taskId: result.taskId, status: result.status, output: result.output };
      }
      if (provider === 'jimeng') {
        const result = await this.jimengProvider.pollTask(taskId);
        return { taskId, status: result.status, output: result.output };
      }
      if (provider === 'tongyi_wanxiang' || provider === 'tongyi') {
        // P1：通义万相真实轮询，状态映射 PENDING→submitted / RUNNING→running /
        // SUCCEEDED→succeeded / FAILED|CANCELED|UNKNOWN→failed
        const result = await this.tongyiProvider.queryTask(taskId);
        const output: Record<string, unknown> = { urls: result.urls };
        if (result.error) output.error = result.error;
        return { taskId, status: result.status, output };
      }
      return { taskId, status: 'unknown' };
    } catch (error) {
      this.logger.error(`查询图片任务状态失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }
}
