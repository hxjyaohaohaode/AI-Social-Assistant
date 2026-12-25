/**
 * AI 生成队列定义 — 集中管理队列名、并发数、任务数据契约
 *
 * 设计意图：
 *   1. 队列名常量化：避免在 Producer/Consumer 两端硬编码字符串
 *   2. 任务数据类型显式定义：TypeScript 严格模式零 any，前后端契约清晰
 *   3. 并发数限制为 3：避免压垮上游 AI Provider（DeepSeek/即梦/可灵）
 *   4. 重试策略：3 次重试 + 指数退避（1s/4s/9s），符合任务要求
 *
 * 信息时效：截至 2026-07-19，基于 BullMQ 5.x 官方文档
 * 来源：https://docs.bullmq.io/guide/jobs/lifecycle
 */
import type { JobsOptions } from 'bullmq';

/** 队列名（与 queue-names.ts 保持一致，重复定义以隔离模块边界） */
export const AI_GENERATION_QUEUE_NAME = 'ai-generation';

/** 队列并发数：限制 Worker 同时处理的任务数 */
export const AI_GENERATION_CONCURRENCY = 3;

/** AI 生成任务类型（与 DTO 中的生成类型对齐） */
export type AiGenerationJobType =
    | 'text'
    | 'image'
    | 'video'
    | 'mixcut'
    | 'viral-analyze';

/** AI 生成任务数据契约 */
export interface AiGenerationJobData {
    /** 触发生成的用户 ID（用于权限校验与事件推送） */
    userId: string;
    /** 生成类型 */
    type: AiGenerationJobType;
    /** 生成参数（与对应 DTO 结构一致） */
    params: Record<string, unknown>;
    /** 关联的生成历史记录 ID（用于状态回写） */
    historyId: string;
}

/** AI 生成任务返回值契约 */
export interface AiGenerationJobResult {
    /** 任务是否成功 */
    success: boolean;
    /** 生成结果（成功时） */
    result?: Record<string, unknown>;
    /** 错误信息（失败时） */
    error?: string;
    /** 完成时间戳 */
    completedAt: number;
}

/** 默认任务选项：3 次重试 + 指数退避 */
export const AI_GENERATION_JOB_OPTIONS: JobsOptions = {
    attempts: 3,
    backoff: {
        type: 'exponential',
        delay: 1000,
    },
    removeOnComplete: { count: 100 },
    removeOnFail: { count: 200 },
};
