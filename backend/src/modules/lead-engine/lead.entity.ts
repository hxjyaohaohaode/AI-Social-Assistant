import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';

/**
 * 线索来源类型枚举（Task 19.1）。
 * - comment: 评论留言
 * - direct_message: 私信
 * - follow: 新关注
 * - form: 表单提交（兼容现有 source 字段值）
 * - profile: 主页访问（兼容现有 source 字段值）
 *
 * 兼容说明：现有 LeadEntity.source 字段值包括 'comment' | 'dm' | 'form' | 'profile'，
 * 本字段为 Task 19.1 新增，采用更明确的 'direct_message' 命名（替代 'dm'），
 * 旧数据通过迁移性查询兼容（详见 LeadEngineService.collectLeadsFromPlatform）。
 */
export type LeadSourceType = 'comment' | 'direct_message' | 'follow' | 'form' | 'profile';

/**
 * 线索状态枚举（Task 19.1）。
 * 与现有 status 字段值完全一致，无破坏性变更。
 */
export type LeadStatus = 'new' | 'contacted' | 'qualified' | 'converted' | 'lost';

/**
 * 线索分级（基于综合评分自动划分）
 * - A: 高价值线索（score >= 80），优先跟进
 * - B: 中高价值线索（60 <= score < 80），常规跟进
 * - C: 中低价值线索（40 <= score < 60），保持观察
 * - D: 低价值线索（score < 40），暂不跟进
 */
export type LeadGrade = 'A' | 'B' | 'C' | 'D';

/**
 * 评分因子快照（Wave 5 客户闭环 / Task 4.2）。
 * 设计意图：评分版本与因子可追溯——记录模型版本、各维度分值、联系方式加分与评分理由；
 * feedback 数组承载转化回流训练样本（第 8 跳：转化事件回写评分模型）。
 */
export interface LeadScoreDetail {
  dimensions: Record<string, number>;
  contactBonus: number;
  reasoning: string;
  modelVersion: string;
  scoredAt: string;
  feedback?: Array<{
    eventType: string;
    amount: number;
    occurredAt: string;
    scoreDelta: number;
    scoreBefore: number;
    scoreAfter: number;
  }>;
}

@Entity('leads')
@Index('IDX_lead_status_created', ['status', 'createdAt'])
@Index('IDX_lead_platform', ['platform'])
@Index('IDX_lead_assigned', ['assignedTo'])
@Index('IDX_lead_source', ['source'])
@Index('IDX_lead_score', ['score'])
export class LeadEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /**
   * Task 19.1: 线索归属用户 ID（账号矩阵的运营人员）。
   * 用于按用户筛选线索列表与统计。
   */
  @Index()
  @Column({ name: 'user_id', type: 'varchar', nullable: true })
  userId: string | null;

  /** 旧版来源字段（保留兼容）：'comment' | 'dm' | 'form' | 'profile' */
  @Column({ type: 'varchar' })
  source: string;

  /**
   * Task 19.1: 新版来源类型字段。
   * 取值更明确（'direct_message' 替代 'dm'），新数据同时写入 source 与 sourceType。
   */
  @Column({ name: 'source_type', type: 'varchar', nullable: true })
  sourceType: LeadSourceType;

  @Column({ type: 'varchar' })
  platform: string;

  /**
   * Wave 5 客户闭环（Task 4.2）：线索的内容来源归因（采集互动发生的内容/作品 ID）。
   * 显式落列（而非仅埋 metadata.sourceUrl），支撑转化事件按内容维度归因查询。
   */
  @Index()
  @Column({ name: 'content_id', type: 'varchar', nullable: true })
  contentId: string | null;

  @Column({ name: 'contact_info', type: 'varchar', nullable: true })
  contactInfo: string;

  @Column({ type: 'text' })
  content: string;

  @Column({ default: 0 })
  score: number;

  @Column({ default: 'unknown' })
  intent: 'high' | 'medium' | 'low' | 'unknown';

  /**
   * 线索分级（A/B/C/D），基于 score 自动计算
   * 由 scoreLead/scoreFourDimensions 方法在评分后同步更新
   */
  @Index()
  @Column({ type: 'varchar', length: 2, default: 'D' })
  grade: LeadGrade;

  @Column({ name: 'assigned_to', type: 'varchar', nullable: true })
  assignedTo: string;

  @Column({ default: 'new', type: 'varchar' })
  status: LeadStatus;

  @Column({ type: 'simple-json', nullable: true })
  metadata: Record<string, unknown>;

  /**
   * Wave 5 客户闭环（Task 4.2）：评分因子快照 + 转化回流训练样本。
   * 由 LeadScoringService.scoreLead 评分后写入，applyConversionFeedback 追加 feedback。
   */
  @Column({ name: 'score_detail', type: 'simple-json', nullable: true })
  scoreDetail: LeadScoreDetail | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}