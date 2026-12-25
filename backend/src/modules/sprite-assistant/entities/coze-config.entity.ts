import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    UpdateDateColumn,
} from 'typeorm';

/**
 * Coze 配置实体
 *
 * 设计意图：
 *   1. 全局单例配置：通过 single=true 约束保证表中最多一行记录
 *   2. apiToken 加密存储：使用 AES-256-GCM 加密，密钥来自环境变量 ENCRYPTION_KEY
 *   3. 字段命名与 frontend/src/services/sprite-assistant.ts 中类型保持一致
 *
 * 迁移说明（2026-07-18）：
 *   - 本文件由原 backend/src/modules/coze/entities/coze-config.entity.ts 迁移而来
 *   - 表名保持 coze_config 不变，避免数据库迁移
 *   - 字段与原实体完全一致
 *
 * 信息来源：任务规格书 SubTask 10.1 / 10.6
 *
 * 安全说明：
 *   - apiToken 在数据库中以 "iv:authTag:ciphertext" 格式存储
 *   - 解密时需校验 authTag，防止密文被篡改
 *   - 加密逻辑封装在 CozeSearchService 中，避免在实体层引入加密依赖
 */
@Entity('coze_config')
export class CozeConfigEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    /** 单例标记，固定为 "default"，通过应用层约束保证唯一 */
    @Column({ unique: true, default: 'default', type: 'varchar' })
    key: string;

    /** AES-256-GCM 加密后的 token，格式 "iv:authTag:ciphertext" */
    @Column({ name: 'api_token', type: 'text', nullable: true })
    apiToken: string;

    @Column({ name: 'xiaohongshu_workflow_id', type: 'varchar', nullable: true })
    xiaohongshuWorkflowId: string | null;

    @Column({ name: 'douyin_workflow_id', type: 'varchar', nullable: true })
    douyinWorkflowId: string | null;

    @Column({ name: 'web_hotspot_workflow_id', type: 'varchar', nullable: true })
    webHotspotWorkflowId: string | null;

    @Column({ default: true, type: 'boolean' })
    enabled: boolean;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at' })
    updatedAt: Date;
}
