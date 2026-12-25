import { Logger } from '@nestjs/common';
import type Redis from 'ioredis';

/**
 * 执行态 Redis 快取层 — Task 3.5（deep-harden-fallback-matrix Wave 4）
 *
 * 设计意图：
 *   1. PendingExecutionService / WorkflowOrchestratorService 共享的轻量缓存访问器：
 *      PostgreSQL 为主存储（事实源），Redis 仅作读快取与恢复索引
 *   2. 一致性顺序（缓存侧配合）：
 *      - 读路径：GET 未命中 -> 回源 DB -> 回填（SET EX 剩余 TTL）
 *      - 写路径：先落库，后 DEL 缓存（enqueue 为新建：先库后 SET）
 *   3. fail-open：Redis 不可达仅记录告警日志、不阻断 DB 主链路
 *      （与 AiProviderKeyStateStore 的缓存口径一致；DB 写路径仍 fail-closed）
 *
 * 键空间（模块内约定，避免与他模块冲突）：
 *   sprite:pending:exec:{executionId}   待执行条目 JSON 缓存
 *   sprite:pending:exec:live            未决条目 executionId 索引（恢复扫描重建）
 *   sprite:workflow:exec:{executionId}  工作流执行实例 JSON 缓存
 *
 * 信息时效：截至 2026-08-14
 */
export class ExecutionStateCache {
    private readonly logger = new Logger(ExecutionStateCache.name);

    constructor(private readonly redis: Redis | null) { }

    /** Redis 是否可用（null 表示未注入，直接走 DB） */
    get available(): boolean {
        return this.redis !== null;
    }

    /** 读取 JSON 缓存；未命中返回 null；Redis 故障返回 null（fail-open 不抛错） */
    async getJson<T>(key: string): Promise<T | null> {
        if (!this.redis) return null;
        try {
            const raw = await this.redis.get(key);
            return raw ? (JSON.parse(raw) as T) : null;
        } catch (err) {
            this.logger.warn(`执行态缓存读取失败（fail-open 回源 DB）key=${key}: ${(err as Error).message}`);
            return null;
        }
    }

    /** 写入 JSON 缓存（带 TTL 秒）；Redis 故障仅告警（fail-open） */
    async setJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
        if (!this.redis || ttlSeconds <= 0) return;
        try {
            await this.redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
        } catch (err) {
            this.logger.warn(`执行态缓存写入失败（fail-open）key=${key}: ${(err as Error).message}`);
        }
    }

    /** 删除缓存键（写路径先库后删缓存）；Redis 故障仅告警 */
    async del(key: string): Promise<void> {
        if (!this.redis) return;
        try {
            await this.redis.del(key);
        } catch (err) {
            this.logger.warn(`执行态缓存删除失败 key=${key}: ${(err as Error).message}`);
        }
    }

    /** 向恢复索引集合添加成员（重启恢复扫描的重建目标）；Redis 故障仅告警 */
    async addToIndex(indexKey: string, member: string): Promise<void> {
        if (!this.redis) return;
        try {
            await this.redis.sadd(indexKey, member);
        } catch (err) {
            this.logger.warn(`执行态索引重建失败 key=${indexKey} member=${member}: ${(err as Error).message}`);
        }
    }
}

/** 待执行条目缓存键 */
export function pendingCacheKey(executionId: string): string {
    return `sprite:pending:exec:${executionId}`;
}

/** 未决条目恢复索引键 */
export const PENDING_LIVE_INDEX_KEY = 'sprite:pending:exec:live';

/** 工作流执行实例缓存键 */
export function workflowCacheKey(executionId: string): string {
    return `sprite:workflow:exec:${executionId}`;
}

/** 工作流未决恢复索引键 */
export const WORKFLOW_LIVE_INDEX_KEY = 'sprite:workflow:exec:live';