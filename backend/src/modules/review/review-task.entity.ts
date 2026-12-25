﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * 审核维度评分
 * 每个维度 0-100 分，低于阈值（默认 60）视为不通过
 */
export interface ReviewDimensionScore {
  /** 平台合规性：是否违反平台规则 */
  platformCompliance: number;
  /** 品牌一致性：是否与品牌调性一致 */
  brandConsistency: number;
  /** 内容质量：文案/画面/音效质量 */
  contentQuality: number;
  /** 差异化：与同质化内容的区分度 */
  differentiation: number;
}

/**
 * 审核阶段
 * - first: 初审（AI 自动 + 人工初查）
 * - second: 复审（组长复核）
 * - final: 终审（负责人终审发布）
 *
 * 设计意图：实现 Task 16.3 分级审核流程，每阶段独立通过/驳回，
 * 任一阶段驳回即回到创作者修改，全部通过后方可发布。
 */
export type ReviewStage = 'first' | 'second' | 'final';

/**
 * 审核任务实体
 * 承载内容审核全流程数据：AI 自动初审 → 人工复审 → 通过/驳回
 * 支撑 12 步闭环中「审核质检」环节
 */
@Entity('review_tasks')
export class ReviewTaskEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id' })
  userId: string;

  /** 关联内容 ID（content 模块） */
  @Column({ name: 'content_id' })
  contentId: string;

  /** 内容标题快照（便于审核列表展示） */
  @Column({ name: 'content_title', type: 'varchar', nullable: true })
  contentTitle: string;

  /** 目标平台 */
  @Column()
  platform: string;

  /** 审核类型 */
  @Column({
    type: 'varchar',
    default: 'pre_publish',
  })
  reviewType: 'pre_publish' | 'post_publish' | 'appeal';

  /** 审核状态 */
  @Column({
    type: 'varchar',
    default: 'pending',
  })
  status: 'pending' | 'ai_reviewing' | 'ai_passed' | 'ai_rejected' | 'approved' | 'rejected';

  /**
   * 当前审核阶段（Task 16.3 分级审核）
   * - first: 初审阶段
   * - second: 复审阶段（初审通过后流转）
   * - final: 终审阶段（复审通过后流转）
   *
   * 流转规则：
   *   提交审核 → first
   *   first 通过 → second
   *   second 通过 → final
   *   final 通过 → status='approved'（允许发布）
   *   任一阶段驳回 → status='rejected'（回到创作者修改）
   */
  @Column({
    type: 'varchar',
    default: 'first',
  })
  stage: ReviewStage;

  /**
   * 各阶段审核记录（Task 16.3 分级审核历史）
   * 数组顺序对应 first → second → final 的审核流转
   * 每个元素记录该阶段的审核人、时间、意见与驳回原因
   */
  @Column({ name: 'stage_history', type: 'simple-json', nullable: true })
  stageHistory: Array<{
    stage: ReviewStage;
    reviewerId: string;
    action: 'approved' | 'rejected';
    comment?: string;
    rejectReason?: string;
    reviewedAt: string;
  }> | null;

  /** AI 审核评分（各维度） */
  @Column({ name: 'ai_scores', type: 'simple-json', nullable: true })
  aiScores: ReviewDimensionScore | null;

  /** AI 总评分（加权平均） */
  @Column({ name: 'ai_total_score', type: 'float', nullable: true })
  aiTotalScore: number | null;

  /** AI 审核意见 */
  @Column({ name: 'ai_comment', type: 'text', nullable: true })
  aiComment: string | null;

  /** AI 审核时间 */
  @Column({ name: 'ai_reviewed_at', type: 'timestamp', nullable: true })
  aiReviewedAt: Date | null;

  /** 人工审核人 ID */
  @Column({ name: 'reviewer_id', type: 'varchar', nullable: true })
  reviewerId: string | null;

  /** 人工审核意见 */
  @Column({ name: 'reviewer_comment', type: 'text', nullable: true })
  reviewerComment: string | null;

  /** 人工审核时间 */
  @Column({ name: 'reviewed_at', type: 'timestamp', nullable: true })
  reviewedAt: Date | null;

  /** 驳回原因分类 */
  @Column({ name: 'reject_reason', type: 'varchar', nullable: true })
  rejectReason: string | null;

  /** 修改建议（JSON 数组） */
  @Column({ name: 'suggestions', type: 'simple-json', nullable: true })
  suggestions: string[] | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
