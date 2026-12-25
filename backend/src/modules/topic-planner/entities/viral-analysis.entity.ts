import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn } from 'typeorm';

/**
 * 爆款分析实体
 *
 * 设计意图：
 *   原属 viral-replicator 模块，现已合并到 topic-planner 作为"选题参考工具"。
 *   通过分析竞品爆款内容的结构（钩子/痛点/解决方案/CTA）和风格，为选题规划提供参考。
 *   topic 表通过 viralAnalysisId 字段关联本实体，实现"爆款分析 → 选题生成"链路。
 */
@Entity('viral_analyses')
export class ViralAnalysisEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id', type: 'varchar' })
  userId: string;

  @Column({ name: 'source_url', type: 'varchar' })
  sourceUrl: string;

  @Column({ type: 'varchar' })
  platform: string;

  @Column({ type: 'simple-json' })
  structure: { hook: string; painPoint: string; solution: string; cta: string };

  @Column({ type: 'simple-json' })
  style: { visualStyle: string; tone: string; pace: string };

  @Column('simple-array')
  hashtags: string[];

  @Column({ type: 'simple-json', nullable: true })
  variants: Array<Record<string, unknown>>;

  @Column({ default: 'analyzing', type: 'varchar' })
  status: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
