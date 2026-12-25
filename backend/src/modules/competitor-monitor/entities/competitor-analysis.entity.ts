import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { CompetitorAccountEntity } from './competitor-account.entity';

/**
 * 竞品分析报告实体 — AI 分析结果持久化。
 *
 * 设计意图：
 *   1. analysisType 区分三类分析：内容统计 / 策略反推 / 趋势预测
 *   2. reportData 用 simple-json 存储结构化报告，灵活适配不同分析维度
 *   3. generatedAt 独立于 createdAt，便于"重新生成时按生成时间排序"
 *   4. 不存原始 prompt（在 service 中构建），节省存储；只存最终结果
 *
 * 信息时效：截至 2026-07-18
 */
export type CompetitorAnalysisType =
  | 'content_stats'
  | 'strategy_reverse'
  | 'trend';

@Entity('competitor_analyses')
@Index(['competitorAccountId', 'analysisType'])
@Index(['generatedAt'])
export class CompetitorAnalysisEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'competitor_account_id', type: 'varchar' })
  competitorAccountId: string;

  @ManyToOne(() => CompetitorAccountEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'competitor_account_id' })
  competitorAccount: CompetitorAccountEntity;

  @Column({ name: 'analysis_type', type: 'varchar' })
  analysisType: CompetitorAnalysisType;

  /** AI 分析结果（结构化 JSON，字段因 analysisType 而异） */
  @Column({ name: 'report_data', type: 'simple-json' })
  reportData: Record<string, unknown>;

  @Column({ name: 'generated_at', type: 'timestamp' })
  generatedAt: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
