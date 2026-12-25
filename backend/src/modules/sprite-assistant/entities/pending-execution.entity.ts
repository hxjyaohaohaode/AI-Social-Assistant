import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    UpdateDateColumn,
    Index,
} from 'typeorm';
import type { ToolInvocation, ToolContext } from '../tools/types';

/**
 * 待执行工具调用持久化实体 — pending_executions 表（Task 3.5 / M-08 彻底层）
 *
 * 设计意图：
 *   1. 替换原单进程内存 Map：重启不丢、多实例路由可达、可审计、可恢复
 *   2. owner_user_id 独立成列（而非埋在 context JSON 内），使归属校验可下沉为
 *      DB 复合条件 UPDATE ... WHERE execution_id=? AND owner_user_id=? AND status='pending'
 *      （C-01/C-02 口径：affected 检查 + 不匹配统一 404，防存在性探测）
 *   3. status 状态机 + version 乐观锁：并发双确认同一 executionId 时，
 *      数据库行级锁保证两条条件 UPDATE 串行，仅第一条 affected=1，
 *      第二条因 status 已离开 pending 而 affected=0，拒绝
 *   4. invocation/context 用 simple-json 列（对齐项目既有实体风格），
 *      确认执行时从持久化行完整还原 ToolExecutor 所需的调用上下文
 *   5. expire_at 为业务 TTL（默认 5 分钟），过期行由清理任务置 expired（保留审计痕迹）
 *
 * 状态机：pending -> confirmed（dequeue/remove 消费） | rejected（用户拒绝） | expired（TTL 清理）
 *
 * 信息时效：截至 2026-08-14
 */
@Entity('pending_executions')
@Index('IDX_pe_owner_status', ['ownerUserId', 'status'])
@Index('IDX_pe_status_expire', ['status', 'expireAt'])
export class PendingExecutionEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    /** 执行 ID（confirm/reject 接口凭据，全局唯一） */
    @Column({ name: 'execution_id', type: 'varchar', unique: true })
    executionId: string;

    /** 归属用户 id（冗余自 context.userId，归属校验下沉 DB 的依据） */
    @Column({ name: 'owner_user_id', type: 'varchar' })
    ownerUserId: string;

    /** 目标工具名（审计与排障直读） */
    @Column({ name: 'tool_name', type: 'varchar' })
    toolName: string;

    /** 工具调用请求快照（ToolInvocation 序列化） */
    @Column({ name: 'invocation_payload', type: 'simple-json' })
    invocationPayload: ToolInvocation;

    /** 工具上下文快照（ToolContext 序列化，确认执行时还原） */
    @Column({ name: 'context_payload', type: 'simple-json' })
    contextPayload: ToolContext;

    /** 需要确认的原因（返回给前端展示） */
    @Column({ type: 'text' })
    reason: string;

    /** 状态机：pending / confirmed / rejected / expired */
    @Column({ type: 'varchar', default: 'pending' })
    status: 'pending' | 'confirmed' | 'rejected' | 'expired';

    /** 过期时间（业务 TTL，默认创建后 5 分钟） */
    @Column({ name: 'expire_at', type: 'timestamp' })
    expireAt: Date;

    /** 乐观锁版本号（每次状态流转 +1） */
    @Column({ type: 'integer', default: 1 })
    version: number;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at' })
    updatedAt: Date;
}