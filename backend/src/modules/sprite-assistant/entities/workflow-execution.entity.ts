import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    UpdateDateColumn,
    Index,
} from 'typeorm';
import type {
    WorkflowGraph,
    NodeStatus,
    NodeResult,
} from '../workflow-types';

/**
 * 工作流执行实例持久化实体 — workflow_executions 表（Task 3.5 / M-08 彻底层）
 *
 * 设计意图：
 *   1. 替换 WorkflowOrchestratorService 的单进程内存 Map：重启后 get/retry/fallback
 *      仍可定位执行实例，多实例部署路由可达
 *   2. owner_user_id 独立成列：getExecution/retryNode/fallbackNode 的归属校验
 *      下沉为 DB 复合条件（WHERE execution_id=? AND owner_user_id=?），
 *      不匹配或不存在统一 404（C-01/C-02 口径，防存在性探测）
 *   3. version 乐观锁：读-验-写（加载时取版本，写回时 WHERE version=? + affected 检查），
 *      并发 retryNode/fallbackNode 同一实例时仅先到者生效，后者明确冲突
 *   4. graph/node_statuses/node_results/shared_state 四个 JSON 快照完整还原
 *      WorkflowExecution 域对象（simple-json 对齐项目既有实体风格）
 *   5. expire_at 为保留期 TTL（默认创建后 7 天）：清理任务仅回收
 *      已终态（completed/failed/cancelled）且过期的行；未决执行永不因 TTL 丢失
 *
 * 状态机：pending -> running -> completed | failed | cancelled
 *
 * 信息时效：截至 2026-08-14
 */
@Entity('workflow_executions')
@Index('IDX_we_owner_status', ['ownerUserId', 'status'])
@Index('IDX_we_status_expire', ['status', 'expireAt'])
export class WorkflowExecutionEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    /** 执行实例 id（域对象 WorkflowExecution.id，全局唯一） */
    @Column({ name: 'execution_id', type: 'varchar', unique: true })
    executionId: string;

    /** 归属用户 id（发起者，归属校验依据） */
    @Column({ name: 'owner_user_id', type: 'varchar' })
    ownerUserId: string;

    /** 关联的工作流图快照（WorkflowGraph 序列化） */
    @Column({ type: 'simple-json' })
    graph: WorkflowGraph;

    /** 各节点状态映射（nodeId -> NodeStatus） */
    @Column({ name: 'node_statuses', type: 'simple-json' })
    nodeStatuses: Record<string, NodeStatus>;

    /** 各节点执行结果（nodeId -> NodeResult） */
    @Column({ name: 'node_results', type: 'simple-json' })
    nodeResults: Record<string, NodeResult>;

    /** 共享状态（节点间传递数据） */
    @Column({ name: 'shared_state', type: 'simple-json' })
    sharedState: Record<string, unknown>;

    /** 当前执行到的节点 id（完结后为 null） */
    @Column({ name: 'current_node', type: 'varchar', nullable: true })
    currentNode: string | null;

    /** 整体状态：pending / running / completed / failed / cancelled */
    @Column({ type: 'varchar', default: 'running' })
    status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';

    /** 错误信息（失败时） */
    @Column({ name: 'error_message', type: 'text', nullable: true })
    errorMessage: string | null;

    /** 开始时间（ISO 字符串，与域对象 startedAt 语义一致） */
    @Column({ name: 'started_at', type: 'varchar' })
    startedAt: string;

    /** 完成时间（ISO 字符串，未完成为 null） */
    @Column({ name: 'completed_at', type: 'varchar', nullable: true })
    completedAt: string | null;

    /** 过期时间（保留期 TTL，默认创建后 7 天，仅清理终态行） */
    @Column({ name: 'expire_at', type: 'timestamp' })
    expireAt: Date;

    /** 乐观锁版本号（每次写回 +1） */
    @Column({ type: 'integer', default: 1 })
    version: number;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at' })
    updatedAt: Date;
}