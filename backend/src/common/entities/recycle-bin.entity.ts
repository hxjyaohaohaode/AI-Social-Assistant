import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    Index,
} from 'typeorm';

/**
 * 通用回收站表 — 软删除的统一归档中心。
 *
 * 设计意图：
 * 1. entityType 支持任意业务实体（content/asset/topic/lead/followup_task/customer 等）
 * 2. originalData 以 JSON 存储删除前的完整数据，支持完整恢复
 * 3. expireAt 默认 30 天后过期，由定时任务清理过期记录
 * 4. restorable 标识是否可恢复（如依赖外部资源已删除时置为 false）
 * 5. 复合索引 [userId, entityType] 支持按用户+类型查询回收站列表
 * 6. status 字段标识记录当前状态（in_recycle_bin / restored / permanently_deleted）
 *
 * 字段映射（与任务描述对齐）：
 *   - deletedBy ≈ userId（删除者用户 ID，向后兼容现有 AssetRecycleService）
 *   - expiresAt ≈ expireAt（过期时间，向后兼容）
 *   - restoredAt：恢复时间（新增字段，nullable）
 *   - restoredBy：恢复者用户 ID（新增字段，nullable）
 *   - status：记录状态（新增字段，默认 in_recycle_bin）
 *
 * 注意：不与具体业务表建外键，删除时由业务层负责将原数据快照写入 originalData
 *
 * 信息时效：截至 2026-07-19
 */
@Entity('recycle_bin')
@Index(['userId', 'entityType'])
@Index(['entityId'])
@Index(['expireAt'])
@Index(['status'])
export class RecycleBinEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'user_id', type: 'varchar' })
    userId: string;

    @Column({ name: 'entity_type', type: 'varchar' })
    entityType: string;

    @Column({ name: 'entity_id', type: 'varchar' })
    entityId: string;

    @Column({ name: 'original_data', type: 'simple-json' })
    originalData: Record<string, unknown>;

    @Column({ name: 'deleted_at', type: 'timestamp' })
    deletedAt: Date;

    @Column({ name: 'expire_at', type: 'timestamp' })
    expireAt: Date;

    @Column({ type: 'boolean', default: true })
    restorable: boolean;

    /**
     * 恢复时间（恢复操作时记录，用于审计）
     * 向后兼容：旧数据无此字段，新数据恢复时填充
     */
    @Column({ name: 'restored_at', type: 'timestamp', nullable: true })
    restoredAt: Date | null;

    /**
     * 恢复者用户 ID（恢复操作时记录，用于审计）
     * 向后兼容：旧数据无此字段，新数据恢复时填充
     */
    @Column({ name: 'restored_by', type: 'varchar', nullable: true })
    restoredBy: string | null;

    /**
     * 记录状态：
     *   - in_recycle_bin：在回收站中（默认）
     *   - restored：已恢复
     *   - permanently_deleted：已彻底删除
     */
    @Column({
        type: 'varchar',
        default: 'in_recycle_bin',
    })
    status: 'in_recycle_bin' | 'restored' | 'permanently_deleted';

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;
}
