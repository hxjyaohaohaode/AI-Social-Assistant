import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    DeleteDateColumn,
    Index,
} from 'typeorm';

/**
 * AI 生成历史表 — 统一记录所有 AI 模型调用的输入输出。
 *
 * 设计意图：
 * 1. 覆盖 deepseek/jimeng/kling/edge-tts/doubao-tts/minimax 六大主流模型供应商
 * 2. resultType 区分 text/image/video/audio 四类输出，resultUrls 以 JSON 数组存储多结果
 * 3. cost 以 JSON 存储，灵活支持 tokens（LLM）/ seconds（音视频）/ cents（计费）三种计量
 * 4. conversationId 关联多轮对话（同 ID 的记录构成一次会话）
 * 5. status 涵盖 pending→processing→completed/failed 全生命周期
 *
 * 注意：本表与 ai/entities/ai-task.entity.ts 互补
 *   - ai_task 偏向任务调度（含 progress/startedAt/completedAt）
 *   - ai_generation_history 偏向结果归档（含 negativePrompt/parameters/conversationId）
 */
export type AiModelProvider =
    | 'deepseek' | 'jimeng' | 'kling'
    | 'edge-tts' | 'doubao-tts' | 'minimax';

@Entity('ai_generation_history')
@Index(['userId', 'modelProvider'])
@Index(['conversationId'])
@Index(['status'])
export class AiGenerationHistoryEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'user_id', type: 'varchar' })
    userId: string;

    @Column({ name: 'model_provider', type: 'varchar' })
    modelProvider: AiModelProvider;

    @Column({ name: 'model_name', type: 'varchar' })
    modelName: string;

    @Column({ type: 'text', nullable: true })
    prompt: string;

    @Column({ name: 'negative_prompt', type: 'text', nullable: true })
    negativePrompt: string;

    @Column({ type: 'simple-json', default: '{}' })
    parameters: Record<string, unknown>;

    @Column({ name: 'result_type', type: 'varchar' })
    resultType: 'text' | 'image' | 'video' | 'audio';

    @Column({ name: 'result_urls', type: 'simple-json', default: '[]' })
    resultUrls: string[];

    @Column({ type: 'varchar', default: 'pending' })
    status: 'pending' | 'processing' | 'completed' | 'failed';

    @Column({ name: 'error_message', type: 'text', nullable: true })
    errorMessage: string;

    @Column({ type: 'simple-json', default: '{}' })
    cost: { tokens?: number; seconds?: number; cents?: number };

    @Column({ name: 'conversation_id', type: 'varchar', nullable: true })
    conversationId: string;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    /**
     * 软删除时间戳：null 表示未删除，非 null 表示已移入回收站
     * 设计意图：配合 TypeORM softRemove 实现"删除到回收站"语义，
     *   普通查询自动过滤已删除记录，回收站查询可加 withDeleted 恢复
     */
    @DeleteDateColumn({ name: 'deleted_at', nullable: true })
    deletedAt: Date | null;
}
