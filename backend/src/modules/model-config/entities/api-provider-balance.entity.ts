import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    UpdateDateColumn,
    Index,
    Unique,
} from 'typeorm';

/**
 * API 供应商余额表 — 实时跟踪各 AI 服务商的账户余额与配额。
 *
 * 设计意图：
 * 1. provider 覆盖主流厂商（deepseek/jimeng/kling/volcengine/minimax 等）
 * 2. apiKeyRef 存储加密后的 API Key 引用（明文由 api-key-crypto.service 解密）
 * 3. balance/quota/usedCount 三维数据支撑成本看板与配额预警
 * 4. lastSyncAt 记录最近同步时间，由定时任务定期刷新余额
 * 5. rawResponse 保留供应商原始响应，便于排查同步异常
 * 6. [userId, provider] 唯一约束确保每用户每供应商仅一条记录
 *
 * 注意：与 model-config/entities/model-quota.entity.ts 互补
 *   - model_quota 关注配额策略（月度/日度周期、告警阈值）
 *   - api_provider_balance 关注账户实际余额（供应商返回的真实数值）
 */
export type ApiProvider =
    | 'deepseek' | 'jimeng' | 'kling' | 'volcengine' | 'minimax' | string;

@Entity('api_provider_balance')
@Unique('uq_user_provider', ['userId', 'provider'])
@Index(['userId'])
@Index(['provider'])
export class ApiProviderBalanceEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'user_id', type: 'varchar' })
    userId: string;

    @Column({ type: 'varchar' })
    provider: ApiProvider;

    @Column({ name: 'api_key_ref', type: 'varchar' })
    apiKeyRef: string;

    @Column({ type: 'real', default: 0 })
    balance: number;

    @Column({ type: 'real', default: 0 })
    quota: number;

    @Column({ name: 'used_count', type: 'int', default: 0 })
    usedCount: number;

    @Column({ name: 'last_sync_at', type: 'timestamp', nullable: true })
    lastSyncAt: Date | null;

    @Column({ name: 'raw_response', type: 'simple-json', nullable: true })
    rawResponse: Record<string, unknown> | null;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at' })
    updatedAt: Date;
}
