import {
    Injectable,
    Logger,
    NotFoundException,
    BadRequestException,
    Inject,
    Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, MoreThan, LessThan } from 'typeorm';
import { Cron, CronExpression } from '@nestjs/schedule';
import { randomUUID } from 'crypto';
import type Redis from 'ioredis';
import { ToolInvocation, ToolContext } from '../tools/types';
import { PendingExecutionEntity } from '../entities/pending-execution.entity';
import { REDIS_DEFAULT_CLIENT } from '../../../common/redis/redis.module';
import { FallbackMatrixService } from '../../../common/fallback/fallback-matrix.service';
import { FallbackLayer } from '../../../common/fallback/fallback-strategy.types';
import { ExecutionStateCache, pendingCacheKey, PENDING_LIVE_INDEX_KEY } from './execution-state.cache';

/**
 * 待执行工具调用条目
 */
export interface PendingExecution {
    /** 执行 ID（用于 confirm/reject 接口） */
    executionId: string;
    /** 工具调用请求 */
    invocation: ToolInvocation;
    /** 工具上下文 */
    context: ToolContext;
    /** 创建时间戳 */
    createdAt: number;
    /** 过期时间戳（默认 5 分钟） */
    expireAt: number;
    /** 确认原因（说明为何需要确认） */
    reason: string;
}

/**
 * 待执行工具调用队列 — 管理"需用户确认"的工具调用的暂存与确认/拒绝流程。
 *
 * 存储架构（Task 3.5 / M-08 彻底层，替换原内存 Map）：
 *   - 主存储：PostgreSQL pending_executions 表（事实源；重启不丢、多实例可达、可审计）
 *   - 快取层：Redis（读加速 + 重启恢复索引），fail-open，不可达不阻断主链路
 *   - 兜底矩阵：注册 EXECUTION_STATE 层（primary=postgres_persistent，
 *     fallback=redis_cache 只读降级）；读路径 peek 经矩阵执行，
 *     写路径（enqueue/dequeue/reject）fail-closed 不降级——确认/拒绝语义
 *     不允许缓存层承接（防止"假装确认成功"的假成功路径）
 *
 * 归属校验（C-02，Task 1.4 口径保持）：
 *   下沉为 DB 复合条件原子 UPDATE
 *     WHERE execution_id=? AND owner_user_id=? AND status='pending' AND expire_at > now
 *   affected=1 才继续；affected=0（不存在 / 非 owner / 已消费 / 已过期四种情况）
 *   统一抛 NotFoundException（404，防存在性探测）。并发双确认时数据库行级锁
 *   保证串行，仅先到者 affected=1，后到者拒绝。
 *
 * 状态机：pending -> confirmed（dequeue/remove）| rejected（reject）| expired（TTL 清理）
 *
 * 信息时效：截至 2026-08-14
 */
@Injectable()
export class PendingExecutionService {
    private readonly logger = new Logger(PendingExecutionService.name);
    /** Redis 快取访问器（null client 时全部操作退化为直连 DB） */
    private readonly cache: ExecutionStateCache;
    /** 默认 TTL：5 分钟 */
    private readonly defaultTtlMs = 5 * 60 * 1000;

    constructor(
        @InjectRepository(PendingExecutionEntity)
        private readonly repo: Repository<PendingExecutionEntity>,
        @Optional()
        @Inject(REDIS_DEFAULT_CLIENT)
        redis: Redis | null,
        @Optional()
        private readonly fallbackMatrix?: FallbackMatrixService,
    ) {
        this.cache = new ExecutionStateCache(redis);
    }

    /** 模块初始化：注册 EXECUTION_STATE 兜底策略 + 重启恢复扫描 */
    async onModuleInit(): Promise<void> {
        this.registerExecutionStateLayer();
        await this.recoverPendingExecutions();
    }

    /**
     * 注册 EXECUTION_STATE 层（deep-harden Wave 4 约定通道名）。
     * 写路径不接入矩阵降级（fail-closed），理由见类头注释。
     */
    private registerExecutionStateLayer(): void {
        if (!this.fallbackMatrix) return;
        this.fallbackMatrix.registerLayer({
            layer: FallbackLayer.EXECUTION_STATE,
            primary: {
                channel: 'postgres_persistent',
                executor: 'PendingExecutionService',
                degradeCondition: 'PostgreSQL 执行态主存储不可达（连接失败/超时）',
            },
            fallbacks: [
                {
                    channel: 'redis_cache',
                    executor: 'PendingExecutionService',
                    degradeCondition: 'DB 不可用时读 Redis 快照（只读降级；写路径 fail-closed 不降级）',
                },
            ],
            policy: {
                failureThreshold: 3,
                cooldownSeconds: 30,
                maxRetries: 0,
                halfOpenProbeSeconds: 60,
            },
        });
    }

    /**
     * 重启恢复扫描（Task 3.5）：未决且未过期的条目重建 Redis 缓存与 live 索引；
     * 已过期的未决条目就地置 expired（TTL 补扫）。
     */
    private async recoverPendingExecutions(): Promise<void> {
        try {
            const rows = await this.repo.find({ where: { status: 'pending' } });
            const now = Date.now();
            let recovered = 0;
            for (const row of rows) {
                if (row.expireAt.getTime() > now) {
                    const entry = this.toDomain(row);
                    const ttlSeconds = Math.max(1, Math.floor((entry.expireAt - now) / 1000));
                    await this.cache.setJson(pendingCacheKey(row.executionId), entry, ttlSeconds);
                    await this.cache.addToIndex(PENDING_LIVE_INDEX_KEY, row.executionId);
                    recovered++;
                } else {
                    await this.repo.update(
                        { executionId: row.executionId, status: 'pending' },
                        { status: 'expired', version: () => 'version + 1' },
                    );
                }
            }
            this.logger.log(`重启恢复扫描完成：重建 ${recovered} 个未决条目索引，过期清理 ${rows.length - recovered} 条`);
        } catch (err) {
            this.logger.error(`重启恢复扫描失败（不阻断启动）: ${(err as Error).message}`);
        }
    }

    /**
     * 添加待执行条目，返回 executionId。
     * 写路径一致性：先落库（事实源），后写缓存（SET EX 剩余 TTL）。
     */
    async enqueue(
        invocation: ToolInvocation,
        context: ToolContext,
        reason: string,
        ttlMs?: number,
    ): Promise<string> {
        const executionId = randomUUID();
        const now = Date.now();
        const ttl = ttlMs ?? this.defaultTtlMs;
        const expireAt = new Date(now + ttl);
        const entity = this.repo.create({
            executionId,
            ownerUserId: context.userId,
            toolName: invocation.toolName,
            invocationPayload: invocation,
            contextPayload: context,
            reason,
            status: 'pending',
            expireAt,
            version: 1,
        });
        await this.repo.save(entity);
        // 缓存回填（fail-open）：读取路径加速，DB 才是事实源
        await this.cache.setJson(pendingCacheKey(executionId), this.toDomain(entity), Math.floor(ttl / 1000));
        await this.cache.addToIndex(PENDING_LIVE_INDEX_KEY, executionId);
        this.logger.log(
            `已加入待确认队列（持久化）：executionId=${executionId}, tool=${invocation.toolName}, ttl=${ttl}ms`,
        );
        return executionId;
    }

    /**
     * 取出（并消费）待执行条目，归属校验下沉 DB 复合条件原子 UPDATE（C-02）。
     * @throws NotFoundException 执行 ID 不存在、已过期、已被消费或不属于当前调用者
     *   （四种情况同一异常，防存在性探测；并发双确认仅先到者生效）
     */
    async dequeue(executionId: string, actorId: string): Promise<PendingExecution> {
        const row = await this.consume(executionId, actorId, 'confirmed');
        this.logger.log(`用户确认执行：executionId=${executionId}, actorId=${actorId}, tool=${row.invocation.toolName}`);
        return row;
    }

    /** 查看条目（不移除）。读路径：缓存命中直接返回，未命中回源 DB 并回填；
     *  DB 主链路经兜底矩阵执行（EXECUTION_STATE 层），DB 故障时降级读 Redis 快照 */
    async peek(executionId: string): Promise<PendingExecution | null> {
        const cached = await this.cache.getJson<PendingExecution>(pendingCacheKey(executionId));
        if (cached && cached.expireAt > Date.now()) {
            return cached;
        }
        const primary = async (): Promise<PendingExecution | null> => {
            const row = await this.repo.findOne({
                where: { executionId, status: 'pending', expireAt: MoreThan(new Date()) },
            });
            if (!row) return null;
            const entry = this.toDomain(row);
            const ttlSeconds = Math.max(1, Math.floor((entry.expireAt - Date.now()) / 1000));
            await this.cache.setJson(pendingCacheKey(executionId), entry, ttlSeconds);
            return entry;
        };
        if (!this.fallbackMatrix) {
            return primary();
        }
        const outcome = await this.fallbackMatrix.executeWithFallback<PendingExecution | null>(
            FallbackLayer.EXECUTION_STATE,
            primary,
            [async (): Promise<PendingExecution> => {
                // 只读降级：DB 不可用时读缓存快照；快照也无值则视为失败（禁止假成功）
                const snapshot = await this.cache.getJson<PendingExecution>(pendingCacheKey(executionId));
                if (!snapshot || snapshot.expireAt <= Date.now()) {
                    throw new Error('Redis 只读降级快照不可用');
                }
                return snapshot;
            }],
            { resourceId: `pending:${executionId}` },
        );
        return outcome.success ? outcome.value ?? null : null;
    }

    /** 移除并返回指定条目（含归属校验，行为同 dequeue；1.4 语义别名） */
    async remove(executionId: string, actorId: string): Promise<PendingExecution> {
        return this.dequeue(executionId, actorId);
    }

    /** 拒绝执行：消费条目（含归属校验）并返回被拒绝的执行信息 */
    async reject(executionId: string, actorId: string, rejectReason?: string): Promise<PendingExecution> {
        const entry = await this.consume(executionId, actorId, 'rejected');
        this.logger.log(
            `用户拒绝执行：executionId=${executionId}, tool=${entry.invocation.toolName}, reason=${rejectReason ?? '未提供'}`,
        );
        return entry;
    }

    /** 当前未决队列长度（status=pending 的持久化行数，含可能已过期未清理的条目） */
    async size(): Promise<number> {
        return this.repo.count({ where: { status: 'pending' } });
    }

    /**
     * TTL 定期清理：过期的未决条目置 expired（保留审计痕迹）。
     * 惰性校验（consume 的 expire_at > now 条件）兜底清理间隙的过期访问。
     */
    @Cron(CronExpression.EVERY_MINUTE)
    async cleanupExpired(): Promise<void> {
        try {
            const result = await this.repo.update(
                { status: 'pending', expireAt: LessThan(new Date()) },
                { status: 'expired', version: () => 'version + 1' },
            );
            if (result.affected && result.affected > 0) {
                this.logger.log(`TTL 清理：${result.affected} 个过期待执行条目已置 expired`);
            }
        } catch (err) {
            this.logger.warn(`TTL 清理任务失败（下轮重试）: ${(err as Error).message}`);
        }
    }

    // ====== 内部方法 ======

    /**
     * 原子消费（C-02 归属校验下沉 DB）：
     *   UPDATE pending_executions SET status=:target, version=version+1
     *   WHERE execution_id=? AND owner_user_id=? AND status='pending' AND expire_at > now
     * affected=1 -> 读回完整行并删缓存（写路径先库后删缓存）；
     * affected=0 -> 统一 404（不存在/非 owner/已消费/已过期不可区分，防探测）。
     * 并发双确认：数据库行级锁串行化两条 UPDATE，仅先到者 affected=1。
     */
    private async consume(
        executionId: string,
        actorId: string,
        targetStatus: 'confirmed' | 'rejected',
    ): Promise<PendingExecution> {
        const result = await this.repo.update(
            { executionId, ownerUserId: actorId, status: 'pending', expireAt: MoreThan(new Date()) },
            { status: targetStatus, version: () => 'version + 1' },
        );
        if (!result.affected || result.affected === 0) {
            throw new NotFoundException(`执行 ID ${executionId} 不存在或无权访问`);
        }
        const row = await this.repo.findOne({ where: { executionId } });
        if (!row) {
            // 理论不可达（affected=1 后行必存在）；防御性兜底保持 404 语义
            throw new NotFoundException(`执行 ID ${executionId} 不存在或无权访问`);
        }
        await this.cache.del(pendingCacheKey(executionId));
        return this.toDomain(row);
    }

    /** 持久化行 -> 域对象（对外接口保持 1.4 形态不变） */
    private toDomain(row: PendingExecutionEntity): PendingExecution {
        return {
            executionId: row.executionId,
            invocation: row.invocationPayload,
            context: row.contextPayload,
            createdAt: row.createdAt ? new Date(row.createdAt).getTime() : Date.now(),
            expireAt: new Date(row.expireAt).getTime(),
            reason: row.reason,
        };
    }

    /** 校验执行 ID 是否合法（避免 BadRequest） */
    static validateExecutionId(executionId: string): void {
        if (!executionId || executionId.trim().length === 0) {
            throw new BadRequestException('executionId 不能为空');
        }
    }
}