/**
 * AI 生成队列处理器 — 异步消费 AI 生成任务并通过 RealtimeService 推送进度
 *
 * 设计意图：
 *   1. @Processor 装饰器声明消费 AI_GENERATION_QUEUE 队列
 *   2. 并发数限制为 3（通过 { concurrency } 配置），避免压垮上游 AI Provider
 *   3. 进度推送节点：0% 开始 → 50% 已提交 → 90% 已查询到结果 → 100% 完成
 *   4. 失败推送 ai_generation_failed，成功推送 ai_generation_complete
 *   5. 重试 3 次 + 指数退避（由队列默认 JobOptions 配置）
 *
 * 与现有 AiGenerationProcessor 旧版的关系：
 *   - 旧版通过 NotificationGateway.pushProgress 推送 'ai:progress' 事件
 *   - 新版通过 RealtimeService.pushToUser 推送 'ai_generation_progress' 等事件
 *   - 新版按 job.name（type）路由到 AiGenerationService 对应方法
 *
 * 信息时效：截至 2026-07-19，基于 BullMQ 5.x + NestJS 11 官方文档
 */
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Logger } from '@nestjs/common';
import { AiGenerationService } from '../../modules/ai-studio/services/ai-generation.service';
import { RealtimeService } from '../../modules/realtime/realtime.service';
import { RealtimeEvent } from '../../modules/realtime/realtime.events';
import {
  AiGenerationJobData,
  AiGenerationJobResult,
  AiGenerationJobType,
  AI_GENERATION_CONCURRENCY,
  AI_GENERATION_QUEUE_NAME,
} from '../queues/ai-generation.queue';
import {
  GenerateTextDto,
  GenerateImageDto,
  GenerateVideoDto,
  MixcutDto,
  ViralAnalyzeDto,
} from '../../modules/ai-studio/dto/ai-generation.dto';

/** 进度阶段常量 */
const PROGRESS_START = 0;
const PROGRESS_SUBMITTED = 50;
const PROGRESS_RESULT_READY = 90;
const PROGRESS_COMPLETE = 100;

@Processor(AI_GENERATION_QUEUE_NAME, { concurrency: AI_GENERATION_CONCURRENCY })
export class AiGenerationProcessor extends WorkerHost {
  private readonly logger = new Logger(AiGenerationProcessor.name);

  constructor(
    private readonly generationService: AiGenerationService,
    private readonly realtime: RealtimeService,
  ) {
    super();
  }

  async process(
    job: Job<AiGenerationJobData, AiGenerationJobResult, string>,
  ): Promise<AiGenerationJobResult> {
    const { userId, type, params, historyId } = job.data;
    this.logger.log(
      `处理 AI 生成任务: jobId=${job.id}, type=${type}, userId=${userId}, historyId=${historyId}`,
    );

    try {
      // 0% 阶段：任务开始
      this.pushProgress(userId, job.id || '', historyId, PROGRESS_START, '任务已开始');

      // 50% 阶段：参数已校验，即将调用 Provider
      this.pushProgress(userId, job.id || '', historyId, PROGRESS_SUBMITTED, '已提交生成请求');

      const result = await this.dispatchByType(type, params, userId);

      // 90% 阶段：已拿到 Provider 结果，进行后处理
      this.pushProgress(userId, job.id || '', historyId, PROGRESS_RESULT_READY, '生成结果已就绪');

      // 100% 阶段：任务完成
      const completedAt = Date.now();
      this.pushComplete(userId, job.id || '', historyId, result);

      return {
        success: true,
        result: result as unknown as Record<string, unknown>,
        completedAt,
      };
    } catch (error) {
      const errorMessage = (error as Error).message;
      this.logger.error(
        `AI 生成任务失败: jobId=${job.id}, type=${type}, error=${errorMessage}`,
        (error as Error).stack,
      );
      this.pushFailed(userId, job.id || '', historyId, errorMessage);
      throw error;
    }
  }

  /** 按 type 路由到 AiGenerationService 对应方法 */
  private async dispatchByType(
    type: AiGenerationJobType,
    params: Record<string, unknown>,
    userId: string,
  ): Promise<unknown> {
    switch (type) {
      case 'text':
        return this.generationService.generateText(
          params as unknown as GenerateTextDto,
          userId,
        );
      case 'image':
        return this.generationService.generateImage(
          params as unknown as GenerateImageDto,
          userId,
        );
      case 'video':
        return this.generationService.generateVideo(
          params as unknown as GenerateVideoDto,
          userId,
        );
      case 'mixcut':
        return this.generationService.mixcut(
          params as unknown as MixcutDto,
          userId,
        );
      case 'viral-analyze':
        return this.generationService.viralAnalyze(
          params as unknown as ViralAnalyzeDto,
          userId,
        );
      default: {
        const exhaustive: never = type;
        throw new Error(`未知的任务类型: ${String(exhaustive)}`);
      }
    }
  }

  /** 推送进度事件 */
  private pushProgress(
    userId: string,
    jobId: string,
    historyId: string,
    progress: number,
    message: string,
  ): void {
    try {
      this.realtime.pushToUser(userId, RealtimeEvent.AI_GENERATION_PROGRESS, {
        jobId,
        historyId,
        progress,
        stage: this.resolveStage(progress),
        message,
        timestamp: Date.now(),
      });
    } catch (error) {
      this.logger.warn(
        `推送进度失败 [jobId=${jobId}]: ${(error as Error).message}`,
      );
    }
  }

  /** 推送完成事件 */
  private pushComplete(
    userId: string,
    jobId: string,
    historyId: string,
    result: unknown,
  ): void {
    try {
      this.realtime.pushToUser(userId, RealtimeEvent.AI_GENERATION_COMPLETE, {
        jobId,
        historyId,
        result: result as Record<string, unknown>,
        timestamp: Date.now(),
      });
    } catch (error) {
      this.logger.warn(
        `推送完成事件失败 [jobId=${jobId}]: ${(error as Error).message}`,
      );
    }
  }

  /** 推送失败事件 */
  private pushFailed(
    userId: string,
    jobId: string,
    historyId: string,
    errorMessage: string,
  ): void {
    try {
      this.realtime.pushToUser(userId, RealtimeEvent.AI_GENERATION_FAILED, {
        jobId,
        historyId,
        error: errorMessage,
        timestamp: Date.now(),
      });
    } catch (error) {
      this.logger.warn(
        `推送失败事件失败 [jobId=${jobId}]: ${(error as Error).message}`,
      );
    }
  }

  /** 根据进度百分比解析阶段标签 */
  private resolveStage(progress: number): string {
    if (progress <= PROGRESS_START) return 'queued';
    if (progress <= PROGRESS_SUBMITTED) return 'submitted';
    if (progress <= PROGRESS_RESULT_READY) return 'processing';
    return 'completed';
  }
}
