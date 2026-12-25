/**
 * 模型提供商配置实体
 *
 * 设计意图：
 *   存储每个 AI Provider 的可配置元数据，包括模型 ID、API 密钥引用、
 *   默认参数、优先级策略、支持的任务类型等。支持自定义 OpenAI 兼容 API
 *   （用户填写 base_url + key + model_name）和模型版本管理。
 *
 * 信息时效：截至 2026-07-15
 */
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

/** 模型类别 */
export type ModelCategory =
  | 'llm'
  | 'vision'
  | 'image'
  | 'video'
  | 'tts'
  | 'asr';

/** 优先级策略 */
export type ProviderPriority = 'low-cost' | 'high-quality' | 'balanced';

/** 任务类型 */
export type ProviderTaskType = 'chat' | 'code' | 'vision' | 'image' | 'video' | 'tts' | 'asr';

/** 模型默认参数 */
export interface ModelParameters {
  temperature?: number;
  topP?: number;
  maxTokens?: number;
}

@Entity('model_providers')
export class ModelProviderEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'provider_key', unique: true })
  @Index()
  providerKey: string;

  @Column()
  vendor: string;

  @Column({ name: 'model_id' })
  modelId: string;

  @Column({ name: 'display_name' })
  displayName: string;

  @Column({
    type: 'varchar',
    comment: '模型类别：llm/vision/image/video/tts/asr',
  })
  category: ModelCategory;

  @Column({ name: 'base_url', type: 'varchar', nullable: true })
  baseUrl: string | null;

  /** 关联 ApiKeyEntity 的 ID（使用系统统一密钥管理时引用） */
  @Column({ name: 'api_key_id', type: 'varchar', nullable: true })
  apiKeyId: string | null;

  /** 自定义 OpenAI 兼容 API 的加密密钥（不占用系统密钥配额） */
  @Column({ name: 'custom_api_key', type: 'text', nullable: true })
  customApiKey: string | null;

  @Column({ name: 'api_secret', type: 'text', nullable: true })
  apiSecret: string | null;

  @Column({ type: 'simple-json', default: '{}' })
  parameters: ModelParameters;

  @Column({
    name: 'priority_strategy',
    default: 'balanced',
    type: 'varchar',
    comment: '优先级策略：low-cost/high-quality/balanced',
  })
  priorityStrategy: ProviderPriority;

  @Column({
    name: 'task_types',
    type: 'simple-json',
    default: '[]',
    comment: '支持的任务类型列表',
  })
  taskTypes: ProviderTaskType[];

  @Column({ name: 'sort_order', default: 0, type: 'int' })
  sortOrder: number;

  @Column({ name: 'is_active', default: true, type: 'boolean' })
  isActive: boolean;

  @Column({ name: 'is_default', default: false, type: 'boolean' })
  isDefault: boolean;

  /** 模型版本（用于同一 Provider 的多版本切换） */
  @Column({ name: 'model_version', type: 'varchar', nullable: true })
  modelVersion: string | null;

  @Column({ name: 'context_window', default: 4096, type: 'int' })
  contextWindow: number;

  @Column({ name: 'price_per_1k_input', type: 'real', default: 0 })
  pricePer1kInput: number;

  @Column({ name: 'price_per_1k_output', type: 'real', default: 0 })
  pricePer1kOutput: number;

  @Column({ name: 'rate_limit_rpm', default: 60, type: 'int' })
  rateLimitRpm: number;

  @Column({ name: 'doc_url', type: 'varchar', nullable: true })
  docUrl: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
