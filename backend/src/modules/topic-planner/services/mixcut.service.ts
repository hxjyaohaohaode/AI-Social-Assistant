import { Injectable, Logger, NotFoundException, ForbiddenException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, QueryDeepPartialEntity } from 'typeorm';
import { Queue } from 'bullmq';
import { InjectQueue } from '@nestjs/bullmq';
import { MixcutTaskEntity } from '../entities/mixcut.entity';
import { CreateMixcutDto } from '../dto/create-mixcut.dto';
import { MIXCUT_QUEUE } from '../../../queue/queue-names';
import { QueueDepthGuardService } from '../../../common/queue/queue-depth-guard.service';

/**
 * 混剪任务视频结果
 */
export interface MixcutVideoResult {
    id: string;
    videoUrl: string;
    coverUrl: string;
    duration: number;
    title: string;
    description: string;
    /** 使用的素材 ID 列表 */
    sourceAssetIds: string[];
    /** 生成方式：ai_generated / template_blend / raw_concat */
    generationType: 'ai_generated' | 'template_blend' | 'raw_concat';
}

/**
 * 混剪分镜计划
 */
export interface MixcutSegmentPlan {
    segmentIndex: number;
    assetIds: string[];
    transition: 'cut' | 'fade' | 'slide' | 'zoom' | 'overlap';
    duration: number;
    prompt: string;
    /** 是否需要在片段上叠加字幕 */
    caption?: string;
    /** 特效类型（可选） */
    effect?: string;
}

/**
 * 混剪服务
 *
 * 设计意图：
 *   原属 mixcut 模块，合并到 topic-planner 作为"内容创作工具"。
 *   负责混剪任务的创建、入队、状态查询、进度更新与结果保存。
 *   实际的视频生成逻辑由 MixcutProcessor（队列消费者）异步执行。
 */
@Injectable()
export class MixcutService {
    private readonly logger = new Logger(MixcutService.name);

    constructor(
        @InjectRepository(MixcutTaskEntity)
        private readonly taskRepo: Repository<MixcutTaskEntity>,
        @InjectQueue(MIXCUT_QUEUE)
        private readonly mixcutQueue: Queue,
        private readonly queueDepthGuard: QueueDepthGuardService,
    ) { }

    /** 创建混剪任务并入队 */
    async create(userId: string, dto: CreateMixcutDto): Promise<MixcutTaskEntity> {
        try {
            if (!dto.assetIds || dto.assetIds.length === 0) {
                throw new Error('请至少上传一个素材');
            }

            const task = this.taskRepo.create({
                userId,
                assetIds: dto.assetIds,
                platform: dto.platform,
                style: dto.style,
                count: dto.count ?? 5,
                durationMin: dto.durationMin ?? 15,
                durationMax: dto.durationMax ?? 60,
                status: 'queued',
                progress: 0,
            });
            const saved = await this.taskRepo.save(task);

            // 入队前检查队列深度，超限触发降级保护（修复7：覆盖所有队列）
            await this.queueDepthGuard.assertQueueAvailable(this.mixcutQueue);

            // 入队异步处理
            await this.mixcutQueue.add('mixcut', {
                taskId: saved.id,
                assetIds: dto.assetIds,
                platform: dto.platform,
                style: dto.style,
                count: dto.count ?? 5,
                durationMin: dto.durationMin ?? 15,
                durationMax: dto.durationMax ?? 60,
                topic: dto.topic,
                bgmStyle: dto.bgmStyle,
                captions: dto.captions,
            });

            this.logger.log(`混剪任务已创建并入队: ${saved.id}，素材数=${dto.assetIds.length}，目标生成数=${dto.count ?? 5}`);
            return saved;
        } catch (error) {
            this.logger.error(`创建混剪任务失败: ${(error as Error).message}`, (error as Error).stack);
            throw error;
        }
    }

    /**
     * 查询任务详情
     * 2026-08-23 IDOR 修复：actor 归属校验（MixcutTaskEntity.userId），
     * 非 owner 一律 403，super_admin（roleCodes）旁路；不传 actor 视为系统内部调用。
     */
    async findOne(id: string, actor?: { id: string; roleCodes?: string[] }): Promise<MixcutTaskEntity> {
        const task = await this.taskRepo.findOne({ where: { id } });
        if (!task) {
            throw new NotFoundException(`混剪任务不存在: ${id}`);
        }
        if (actor && !actor.roleCodes?.includes('super_admin') && task.userId !== actor.id) {
            throw new ForbiddenException('无权操作他人的混剪任务');
        }
        return task;
    }

    /** 查询用户所有任务 */
    async findAllByUser(userId: string, page = 1, limit = 20): Promise<{ items: MixcutTaskEntity[]; total: number }> {
        const [items, total] = await this.taskRepo.findAndCount({
            where: { userId },
            skip: (page - 1) * limit,
            take: limit,
            order: { createdAt: 'DESC' },
        });
        return { items, total };
    }

    /** 更新任务进度 */
    async updateProgress(taskId: string, progress: number, status?: MixcutTaskEntity['status']): Promise<void> {
        const update: { progress: number; status?: MixcutTaskEntity['status'] } = {
            progress: Math.min(100, Math.max(0, progress)),
        };
        if (status) update.status = status;
        await this.taskRepo.update(taskId, update);
    }

    /** 保存最终结果 */
    async saveResult(taskId: string, result: {
        videos: MixcutVideoResult[];
        segmentPlan: MixcutSegmentPlan[];
        generatedCount: number;
        totalDuration: number;
    }): Promise<void> {
        // TypeORM 的 _QueryDeepPartialEntity 对 simple-json 列 (Record<string, unknown>) 的类型推导存在已知限制，
        // result 字段无法直接兼容，整体断言为 QueryDeepPartialEntity 以保留 status/progress 的字面量检查
        await this.taskRepo.update(taskId, {
            status: 'completed',
            progress: 100,
            result,
        } as unknown as QueryDeepPartialEntity<MixcutTaskEntity>);
        this.logger.log(`混剪任务完成: ${taskId}，生成视频数=${result.generatedCount}`);
    }

    /** 标记失败 */
    async markFailed(taskId: string, errorMessage: string): Promise<void> {
        await this.taskRepo.update(taskId, {
            status: 'failed',
            errorMessage,
        });
        this.logger.error(`混剪任务失败: ${taskId}，原因: ${errorMessage}`);
    }
}
