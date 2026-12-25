import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  Query,
  UseGuards,
  NotFoundException,
  ForbiddenException,
  Logger,
  Sse,
  MessageEvent,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { Observable } from 'rxjs';
import { CopywritingService } from './services/copywriting.service';
import { ImageGenerationService } from './services/image-generation.service';
import { VideoGenerationService } from './services/video-generation.service';
import { VideoPipelineService } from './services/video-pipeline.service';
import { TtsService } from './services/tts.service';
import { CopywritingDto } from './dto/copywriting.dto';
import { ImageGenerationDto } from './dto/image-generation.dto';
import { VideoGenerationDto } from './dto/video-generation.dto';
import { DeepSeekProvider } from './providers/deepseek.provider';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
// 漏洞1修复：导入权限装饰器，为 AI 生成类接口添加细粒度权限校验
// 设计意图：与全局 PermissionGuard 配合，确保只有持有 operation:create_content 权限的角色可调用 AI 生成
// 权限对齐：admin/operator/creator 均持有 operation:create_content，viewer 无此权限（符合只读角色定位）
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AiTaskEntity } from './entities/ai-task.entity';
import { AI_GENERATION_QUEUE } from '../../queue/queue-names';

@ApiTags('AI服务')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('operation:create_content')
@Controller('ai')
export class AiController {
  private readonly logger = new Logger(AiController.name);

  constructor(
    private readonly copywritingService: CopywritingService,
    private readonly imageGenerationService: ImageGenerationService,
    private readonly videoGenerationService: VideoGenerationService,
    private readonly videoPipelineService: VideoPipelineService,
    private readonly ttsService: TtsService,
    private readonly deepSeekProvider: DeepSeekProvider,
    @InjectRepository(AiTaskEntity)
    private readonly aiTaskRepo: Repository<AiTaskEntity>,
    @InjectQueue(AI_GENERATION_QUEUE)
    private readonly aiGenerationQueue: Queue,
  ) { }

  @Post('copywriting/generate')
  @RequirePermissions('operation:create_content')
  @ApiOperation({ summary: 'AI文案生成' })
  async generateCopywriting(
    @Body() dto: CopywritingDto,
    @CurrentUser() user: { id: string },
  ) {
    // 异步队列化：创建 pending 任务后投递到 ai-generation 队列，立即返回 taskId
    // 设计意图：原实现同步阻塞 30s+ 等待 LLM 返回，改为异步后前端通过 getTaskStatus 轮询
    const task = this.aiTaskRepo.create({
      taskType: 'copywriting',
      inputParams: dto as unknown as Record<string, unknown>,
      status: 'pending',
      createdBy: user.id,
    });
    await this.aiTaskRepo.save(task);

    await this.aiGenerationQueue.add('copywriting', {
      ...dto,
      taskId: task.id,
      createdBy: user.id,
    });

    this.logger.log(`文案任务已投递队列: taskId=${task.id}`);
    return task;
  }

  @Post('image/generate')
  @RequirePermissions('operation:create_content')
  @ApiOperation({ summary: 'AI图片生成（文生图/图生图）' })
  async generateImage(
    @Body() dto: ImageGenerationDto,
    @CurrentUser() user: { id: string },
  ) {
    // 异步队列化：图片生成耗时较长，投递队列后前端轮询 getTaskStatus
    const task = this.aiTaskRepo.create({
      taskType: 'image_generation',
      inputParams: dto as unknown as Record<string, unknown>,
      status: 'pending',
      createdBy: user.id,
    });
    await this.aiTaskRepo.save(task);

    await this.aiGenerationQueue.add('image-generation', {
      ...dto,
      taskId: task.id,
      createdBy: user.id,
    });

    this.logger.log(`图片任务已投递队列: taskId=${task.id}`);
    return task;
  }

  @Post('video/generate')
  @RequirePermissions('operation:create_content')
  @ApiOperation({ summary: 'AI视频生成（文生视频/图生视频/视频生视频/长视频）' })
  async generateVideo(
    @Body() dto: VideoGenerationDto,
    @CurrentUser() user: { id: string },
  ) {
    // 异步队列化：视频生成耗时最长（含轮询 Kling），投递队列后前端轮询 getTaskStatus
    const task = this.aiTaskRepo.create({
      taskType: 'video_generation',
      inputParams: dto as unknown as Record<string, unknown>,
      status: 'pending',
      createdBy: user.id,
      provider: 'kling',
    });
    await this.aiTaskRepo.save(task);

    await this.aiGenerationQueue.add('video-generation', {
      ...dto,
      taskId: task.id,
      createdBy: user.id,
    });

    this.logger.log(`视频任务已投递队列: taskId=${task.id}`);
    return task;
  }

  @Sse('copywriting/stream')
  @RequirePermissions('operation:create_content')
  @ApiOperation({ summary: 'AI文案生成（SSE流式，逐字输出）' })
  streamCopywriting(
    @Query('topic') topic: string,
    @Query('platform') platform: string,
    @Query('style') style: string,
    @Query('productInfo') productInfo?: string,
    @Query('referenceContent') referenceContent?: string,
    @Query('copyType') copyType?: string,
    @Query('hotspotId') hotspotId?: string,
  ): Observable<MessageEvent> {
    // SSE 流式文案生成：前端用 fetch + ReadableStream 读取，逐字更新 UI
    // 设计意图：避免用户等待 30s+ 才看到首个字符，提升感知性能
    // Task 14：增加 copyType（7 种文案类型）与 hotspotId（采集热点引用）
    if (!topic || !platform || !style) {
      return new Observable<MessageEvent>((subscriber) => {
        subscriber.error(new Error('topic/platform/style 为必填参数'));
      });
    }

    const dto = {
      topic,
      platform: platform as CopywritingDto['platform'],
      style,
      productInfo,
      referenceContent,
      copyType: copyType as CopywritingDto['copyType'] | undefined,
      hotspotId,
    } as CopywritingDto;

    return new Observable<MessageEvent>((subscriber) => {
      (async () => {
        try {
          // buildPrompt 现为 async（需解析 hotspotId）
          const prompt = await this.copywritingService.buildPrompt(dto);
          const stream = this.deepSeekProvider.streamChat(prompt, {
            temperature: 0.8,
            maxTokens: 2048,
          });
          for await (const chunk of stream) {
            subscriber.next({ data: chunk });
          }
          subscriber.complete();
        } catch (err) {
          this.logger.warn(`SSE 文案流式生成失败: ${(err as Error).message}`);
          subscriber.error(err);
        }
      })();
    });
  }

  @Post('video/continue/:taskId')
  @RequirePermissions('operation:create_content')
  @ApiOperation({ summary: '长视频续写（尾帧续写下一段）' })
  async continueLongVideo(
    @Param('taskId') parentTaskId: string,
    @Body() body: { segmentIndex: number; totalSegments: number; tailFrameUrl: string; dto?: Partial<VideoGenerationDto> },
    @CurrentUser() user: { id: string },
  ) {
    const parentTask = await this.aiTaskRepo.findOne({ where: { id: parentTaskId } });
    if (!parentTask) {
      throw new NotFoundException(`任务 ${parentTaskId} 不存在`);
    }
    if (parentTask.createdBy !== user.id) {
      throw new ForbiddenException('无权操作该任务');
    }
    const inputParams = parentTask.inputParams || {};
    const optimizedPrompt = (parentTask.outputResult?.optimizedPrompt as string) || undefined;

    try {
      const result = await this.videoGenerationService.continueLongVideo(
        parentTaskId,
        body.segmentIndex,
        body.totalSegments,
        body.tailFrameUrl,
        undefined,
        optimizedPrompt,
        body.dto,
      );

      const subTask = this.aiTaskRepo.create({
        taskType: 'video_generation',
        inputParams: { ...inputParams, segmentIndex: body.segmentIndex, parentTaskId } as Record<string, unknown>,
        status: 'pending',
        createdBy: user.id,
        provider: 'kling',
        startedAt: new Date(),
        outputResult: { taskId: result.taskId, segmentIndex: body.segmentIndex } as Record<string, unknown>,
      });
      await this.aiTaskRepo.save(subTask);

      // 返回完整 subTask 实体，前端可通过 subTask.id 轮询状态
      return subTask;
    } catch (error) {
      throw error;
    }
  }

  @Get('tasks')
  @ApiOperation({ summary: '获取AI任务列表' })
  async getTasks(
    @CurrentUser() user: { id: string },
    @Query('page') page = 1,
    @Query('pageSize') pageSize = 20,
    @Query('taskType') taskType?: string,
    @Query('status') status?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    const qb = this.aiTaskRepo
      .createQueryBuilder('t')
      .where('t.created_by = :userId', { userId: user.id })
      .orderBy('t.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    if (taskType) {
      qb.andWhere('t.task_type = :taskType', { taskType });
    }
    if (status) {
      qb.andWhere('t.status = :status', { status });
    }
    if (startDate) {
      qb.andWhere('t.created_at >= :startDate', { startDate: new Date(startDate) });
    }
    if (endDate) {
      qb.andWhere('t.created_at <= :endDate', { endDate: new Date(endDate) });
    }

    const [items, total] = await qb.getManyAndCount();
    return { items, total };
  }

  @Get('tasks/:id')
  @ApiOperation({ summary: '获取AI任务详情' })
  async getTaskById(@Param('id') id: string, @CurrentUser() user: { id: string }) {
    const task = await this.aiTaskRepo.findOne({ where: { id } });
    if (!task) {
      throw new NotFoundException(`任务 ${id} 不存在`);
    }
    // 越权防护：仅允许任务创建者查看自己的任务详情
    if (task.createdBy !== user.id) {
      throw new ForbiddenException('无权访问该任务');
    }
    return task;
  }

  @Get('tasks/:id/status')
  @ApiOperation({ summary: '查询任务状态（轮询用）' })
  async getTaskStatus(@Param('id') id: string, @CurrentUser() user: { id: string }) {
    const task = await this.aiTaskRepo.findOne({ where: { id } });
    if (!task) {
      throw new NotFoundException(`任务 ${id} 不存在`);
    }
    // 越权防护：轮询状态同样需要校验归属
    if (task.createdBy !== user.id) {
      throw new ForbiddenException('无权访问该任务');
    }

    try {
      let result: Record<string, unknown>;
      if (task.taskType === 'video_generation') {
        result = await this.videoGenerationService.getTaskStatus(id);
      } else if (task.taskType === 'image_generation') {
        result = await this.imageGenerationService.getTaskStatus(id, task.provider || '');
      } else {
        return { taskId: id, status: task.status };
      }

      if (result.status === 'completed' && task.status !== 'completed') {
        task.status = 'completed';
        task.outputResult = { ...(task.outputResult || {}), ...result } as Record<string, unknown>;
        task.completedAt = new Date();
        await this.aiTaskRepo.save(task);
      } else if (result.status === 'failed' && task.status !== 'failed') {
        task.status = 'failed';
        task.errorMessage = JSON.stringify(result);
        task.completedAt = new Date();
        await this.aiTaskRepo.save(task);
      }

      return result;
    } catch (error) {
      // 轮询降级策略：provider 暂时不可用时返回本地最后已知状态，保证客户端轮询不中断
      // 但必须记录日志，避免错误被完全静默吞噬
      this.logger.warn(`查询任务 ${id} 状态失败，返回降级状态: ${(error as Error).message}`);
      return { taskId: id, status: task.status, error: (error as Error).message };
    }
  }

  // ==================== Pipeline API ====================

  @Post('pipeline/generate')
  @RequirePermissions('operation:create_content')
  @ApiOperation({ summary: '全自动视频生成 Pipeline（文案→分镜→TTS→图片→视频合成）' })
  async pipelineGenerate(
    @Body() body: {
      topic: string;
      platform?: string;
      style?: string;
      targetDuration?: number;
      enableBgm?: boolean;
      ttsVoice?: string;
      variantCount?: number;
      nScenes?: number;
    },
    @CurrentUser() user: { id: string },
  ) {
    const task = this.aiTaskRepo.create({
      taskType: 'video_pipeline',
      inputParams: body as unknown as Record<string, unknown>,
      status: 'processing',
      createdBy: user.id,
      startedAt: new Date(),
    });
    await this.aiTaskRepo.save(task);

    try {
      const result = await this.videoPipelineService.generate({
        topic: body.topic,
        platform: (body.platform as 'douyin' | 'xiaohongshu' | 'wechat_channel') || 'douyin',
        style: body.style || 'trending',
        targetDuration: body.targetDuration || 30,
        enableBgm: body.enableBgm ?? true,
        ttsVoice: body.ttsVoice || 'zh-CN-female',
        variantCount: body.variantCount || 1,
        nScenes: body.nScenes,
      });

      task.status = result.status === 'completed' ? 'completed' : 'failed';
      task.outputResult = result as unknown as Record<string, unknown>;
      task.completedAt = new Date();
      await this.aiTaskRepo.save(task);
      return result;
    } catch (error) {
      task.status = 'failed';
      task.errorMessage = (error as Error).message;
      task.completedAt = new Date();
      await this.aiTaskRepo.save(task);
      throw error;
    }
  }

  @Post('pipeline/quick')
  @RequirePermissions('operation:create_content')
  @ApiOperation({ summary: '快捷视频生成（输入主题一键生成）' })
  async pipelineQuick(
    @Body() body: { topic: string; platform?: string },
    @CurrentUser() user: { id: string },
  ) {
    // 2026-08-23 P2：绑定 user.id 并落最小 ai_task 记录——
    // 此前 quick 路径完全游离于任务体系之外，无法审计归属与追踪状态
    const task = this.aiTaskRepo.create({
      taskType: 'video_pipeline',
      inputParams: {
        ...body,
        platform: body.platform || 'douyin',
        mode: 'quick',
      } as unknown as Record<string, unknown>,
      status: 'processing',
      createdBy: user.id,
      startedAt: new Date(),
    });
    await this.aiTaskRepo.save(task);

    try {
      const result = await this.videoPipelineService.quickGenerate(body.topic, body.platform || 'douyin');
      task.status = 'completed';
      task.outputResult = result as unknown as Record<string, unknown>;
      task.completedAt = new Date();
      await this.aiTaskRepo.save(task);
      return result;
    } catch (error) {
      task.status = 'failed';
      task.errorMessage = (error as Error).message;
      task.completedAt = new Date();
      await this.aiTaskRepo.save(task).catch(() => undefined);
      throw error;
    }
  }

  // ==================== TTS API ====================

  @Post('tts/synthesize')
  @RequirePermissions('operation:create_content')
  @ApiOperation({ summary: 'TTS 语音合成' })
  async ttsSynthesize(
    @Body() body: {
      text: string;
      engine?: string;
      voice?: string;
      rate?: number;
    },
  ) {
    return this.ttsService.synthesize({
      text: body.text,
      engine: body.engine as 'edge' | 'dashscope' | undefined,
      voice: body.voice || 'zh-CN-female',
      rate: body.rate,
    });
  }
}
