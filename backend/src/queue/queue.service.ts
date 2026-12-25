/**
 * 队列服务 — 对外统一的任务投递与状态查询入口
 *
 * 设计意图：
 *   1. 封装 BullMQ Queue 操作，业务层不直接依赖 bullmq
 *   2. addAiGenerationJob：投递 AI 生成任务，返回 jobId 供前端轮询
 *   3. getJobStatus：查询任务实时状态（含进度百分比），供前端进度条展示
 *   4. cancelJob：取消未完成的任务（已完成的任务无法取消）
 *   5. 所有方法带 try-catch：避免队列异常阻塞业务流程
 *
 * 信息时效：截至 2026-07-19，基于 BullMQ 5.x 官方文档
 * 来源：https://docs.bullmq.io/guide/jobs
 */
import { Injectable, Logger, NotFoundException, ForbiddenException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue, Job } from 'bullmq';
import { AI_GENERATION_QUEUE } from './queue-names';
import {
    AiGenerationJobData,
    AiGenerationJobResult,
    AI_GENERATION_JOB_OPTIONS,
} from './queues/ai-generation.queue';

/** 任务状态枚举（前端展示用） */
export type JobStatus = 'waiting' | 'active' | 'completed' | 'failed' | 'delayed' | 'paused';

/** 任务状态响应 */
export interface JobStatusResponse {
    jobId: string;
    status: JobStatus;
    /** 进度百分比 0-100（来自 job.progress） */
    progress: number;
    /** 已处理步骤数（来自 job.processedSteps） */
    step?: number;
    /** 总步骤数（来自 job.totalSteps） */
    totalSteps?: number;
    /** 任务返回值（completed 时有值） */
    result?: AiGenerationJobResult;
    /** 失败原因（failed 时有值） */
    failedReason?: string;
    /** 创建时间戳 */
    timestamp: number;
    /** 完成时间戳 */
    finishedOn?: number;
}

@Injectable()
export class QueueService {
    private readonly logger = new Logger(QueueService.name);

    constructor(
        @InjectQueue(AI_GENERATION_QUEUE)
        private readonly aiGenerationQueue: Queue,
    ) { }

    /**
     * 投递 AI 生成任务
     * @param data 任务数据
     * @returns jobId 任务 ID（前端用于查询进度）
     */
    async addAiGenerationJob(
        data: AiGenerationJobData,
    ): Promise<{ jobId: string }> {
        try {
            const job = await this.aiGenerationQueue.add(
                data.type,
                data as unknown as Record<string, unknown>,
                AI_GENERATION_JOB_OPTIONS,
            );
            this.logger.log(
                `AI 生成任务已投递: jobId=${job.id}, type=${data.type}, userId=${data.userId}`,
            );
            return { jobId: job.id || '' };
        } catch (error) {
            this.logger.error(
                `投递 AI 生成任务失败: ${(error as Error).message}`,
                (error as Error).stack,
            );
            throw error;
        }
    }

    /**
     * 查询任务状态
     *
     * 越权修复（2026-08-22）：BullMQ 默认 jobId 为自增整数可被枚举，
     * 提供 ownerUserId 时校验 job.data.userId 归属，防止跨用户读取生成结果。
     *
     * @param jobId 任务 ID
     * @param ownerUserId 期望的任务所有者（来自 JWT；不传则不做归属校验，仅供内部调用）
     * @returns 任务状态详情
     */
    async getJobStatus(jobId: string, ownerUserId?: string): Promise<JobStatusResponse> {
        const job = (await this.aiGenerationQueue.getJob(jobId)) as
            | Job<AiGenerationJobData, AiGenerationJobResult>
            | null;

        if (!job) {
            throw new NotFoundException(`任务不存在: ${jobId}`);
        }
        this.assertJobOwner(job, ownerUserId);

        const progress = this.resolveProgress(job);
        const status = this.resolveStatus(job);

        return {
            jobId: job.id || jobId,
            status,
            progress,
            step: this.resolveStep(job, 'processedSteps'),
            totalSteps: this.resolveStep(job, 'totalSteps'),
            result: job.returnvalue || undefined,
            failedReason: job.failedReason || undefined,
            timestamp: job.timestamp,
            finishedOn: job.finishedOn || undefined,
        };
    }

    /**
     * 取消任务
     *
     * 越权修复（2026-08-22）：同 getJobStatus，防止跨用户取消他人在跑任务（DoS）。
     *
     * @param jobId 任务 ID
     * @param ownerUserId 期望的任务所有者（来自 JWT；不传则不做归属校验，仅供内部调用）
     * @returns 是否取消成功
     */
    async cancelJob(jobId: string, ownerUserId?: string): Promise<{ success: boolean }> {
        try {
            const job = (await this.aiGenerationQueue.getJob(jobId)) as
                | Job<AiGenerationJobData, AiGenerationJobResult>
                | null;

            if (!job) {
                throw new NotFoundException(`任务不存在: ${jobId}`);
            }
            this.assertJobOwner(job, ownerUserId);

            // 已完成或已失败的任务无法取消
            if (job.finishedOn) {
                this.logger.warn(`任务已结束，无法取消: jobId=${jobId}`);
                return { success: false };
            }

            await job.remove();
            this.logger.log(`任务已取消: jobId=${jobId}`);
            return { success: true };
        } catch (error) {
            // 2026-08-22：越权(403)与不存在(404)必须原样上抛，
            // 不得吞成 {success:false}+200 掩盖越权拦截语义
            if (error instanceof NotFoundException || error instanceof ForbiddenException) throw error;
            this.logger.error(
                `取消任务失败: jobId=${jobId}, ${(error as Error).message}`,
            );
            return { success: false };
        }
    }

    /** 归属校验：ownerUserId 提供时，任务必须属于该用户（2026-08-22 越权修复） */
    private assertJobOwner(job: Job<AiGenerationJobData>, ownerUserId?: string): void {
        if (!ownerUserId) return;
        if (job.data?.userId !== ownerUserId) {
            this.logger.warn(
                `队列任务越权拦截: jobId=${job.id} owner=${job.data?.userId ?? 'unknown'} actor=${ownerUserId}`,
            );
            throw new ForbiddenException('无权访问他人的生成任务');
        }
    }

    /** 解析任务状态为前端展示枚举 */
    private resolveStatus(job: Job): JobStatus {
        if (job.finishedOn) {
            return job.failedReason ? 'failed' : 'completed';
        }
        // BullMQ 5.x：通过 job.delay 判断是否为延迟任务（>0 表示延迟中）
        // 来源：https://api.docs.bullmq.io/interfaces/v5.Job.html#delay
        if (job.delay && job.delay > 0) return 'delayed';
        if (job.processedOn) return 'active';
        return 'waiting';
    }

    /** 解析进度百分比（兼容 number 与 object 格式） */
    private resolveProgress(job: Job): number {
        const progress = job.progress;
        if (typeof progress === 'number') {
            return Math.max(0, Math.min(100, Math.round(progress)));
        }
        if (progress && typeof progress === 'object') {
            const value = (progress as { value?: number }).value;
            if (typeof value === 'number') {
                return Math.max(0, Math.min(100, Math.round(value)));
            }
        }
        return 0;
    }

    /** 解析步骤数（从 job 的 progress object 中提取） */
    private resolveStep(
        job: Job,
        field: 'processedSteps' | 'totalSteps',
    ): number | undefined {
        const progress = job.progress;
        if (progress && typeof progress === 'object') {
            const value = (progress as Record<string, unknown>)[field];
            if (typeof value === 'number') return value;
        }
        return undefined;
    }
}
