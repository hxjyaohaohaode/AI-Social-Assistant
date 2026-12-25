import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    UpdateDateColumn,
    Index,
    Unique,
} from 'typeorm';
import { TrustLevel } from '../enums/trust-level.enum';

/**
 * 系统助手用户配置实体 — 持久化每个用户的助手信任等级与个性化配置。
 *
 * 设计意图：
 *   1. 一用户一记录（unique userId），存储用户对助手的全局配置
 *   2. trustLevel 三级信任策略：FULL_TRUST / PARTIAL_TRUST / CONFIRM_EACH
 *   3. autoExecuteActions 显式声明自动执行的操作列表（覆盖 trustLevel 默认行为）
 *   4. confirmActions 显式声明必须确认的操作列表（最高优先级，安全兜底）
 *   5. customPrompt 用户自定义系统提示词，注入到助手的 LLM 调用上下文
 *
 * 优先级规则（高到低）：
 *   confirmActions > autoExecuteActions > trustLevel 默认判定
 *
 * 信息时效：截至 2026-07-19
 */
@Entity('sprite_assistant_config')
@Unique('uq_user_assistant_config', ['userId'])
@Index(['userId'])
export class SpriteAssistantConfigEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    /** 关联用户 ID（与 users.id 对应） */
    @Column({ name: 'user_id', type: 'varchar' })
    userId: string;

    /**
     * 信任等级 — 默认 PARTIAL_TRUST
     * - FULL_TRUST：完全信任，所有操作自动执行
     * - PARTIAL_TRUST：查询自动 + 写操作需确认
     * - CONFIRM_EACH：所有操作都需确认
     */
    @Column({
        name: 'trust_level',
        type: 'varchar',
        default: TrustLevel.PARTIAL_TRUST,
    })
    trustLevel: TrustLevel;

    /**
     * 自动执行的操作列表 — 显式声明哪些操作可绕过确认
     * 即使 trustLevel=CONFIRM_EACH，列表中的操作仍自动执行
     * 示例：['query.statistics', 'query.topics']
     */
    @Column({ name: 'auto_execute_actions', type: 'simple-json', default: '[]' })
    autoExecuteActions: string[];

    /**
     * 必须确认的操作列表 — 显式声明哪些操作必须确认
     * 即使 trustLevel=FULL_TRUST，列表中的操作仍需确认
     * 示例：['publish.content', 'delete.asset']
     */
    @Column({ name: 'confirm_actions', type: 'simple-json', default: '[]' })
    confirmActions: string[];

    /**
     * 用户自定义系统提示词 — 注入到助手的 LLM 调用
     * 示例："回答时请优先引用最新数据，语气保持专业简洁"
     */
    @Column({ name: 'custom_prompt', type: 'text', nullable: true })
    customPrompt: string;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at' })
    updatedAt: Date;
}
