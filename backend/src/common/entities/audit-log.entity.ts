import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    Index,
} from 'typeorm';

/**
 * 审计日志表 — 用户操作行为的持久化记录。
 *
 * 设计意图：
 * 1. action 覆盖 10 类核心操作（增删改查 + 发布/审批/登录登出/导入导出）
 * 2. beforeData/afterData 以 JSON 存储变更前后快照，支持操作回放与差异比对
 * 3. ip + userAgent 满足安全审计与异常行为溯源需求
 * 4. 复合索引 [userId, action] 支持按用户+操作类型查询行为轨迹
 * 5. 复合索引 [entityType, entityId] 支持按资源查询变更历史
 *
 * 注意：当前 common/interceptors/audit-log.interceptor.ts 仅输出到日志，
 * 本表为后续持久化审计日志提供存储基础，需在 interceptor 中注入 Repository 写入
 */
export type AuditAction =
    | 'create' | 'update' | 'delete' | 'publish'
    | 'approve' | 'reject' | 'login' | 'logout'
    | 'export' | 'import';

@Entity('audit_log')
@Index(['userId', 'action'])
@Index(['entityType', 'entityId'])
@Index(['createdAt'])
export class AuditLogEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'user_id', type: 'varchar' })
    userId: string;

    @Column({ type: 'varchar' })
    action: AuditAction;

    @Column({ name: 'entity_type', type: 'varchar' })
    entityType: string;

    @Column({ name: 'entity_id', type: 'varchar' })
    entityId: string;

    @Column({ name: 'before_data', type: 'simple-json', nullable: true })
    beforeData: Record<string, unknown> | null;

    @Column({ name: 'after_data', type: 'simple-json', nullable: true })
    afterData: Record<string, unknown> | null;

    @Column({ type: 'varchar', nullable: true })
    ip: string;

    @Column({ name: 'user_agent', type: 'text', nullable: true })
    userAgent: string;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;
}
