import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { PlatformAccountEntity } from '../../matrix/entities/platform-account.entity';

/**
 * 账号健康度诊断实体（Task 2.1）。
 *
 * 设计意图：
 *   1. 与 matrix 模块的 infra 健康度（Cookie/Token 有效性）解耦：
 *      - matrix/services/account-health.service.ts 关注"凭证可用性"
 *      - 本模块关注"内容/互动/增长/一致性/风险"五个业务维度
 *   2. overallScore 综合分（0-100），其余子维度各自评分便于定位短板
 *   3. diagnosisReport(TEXT) 存 AI 生成的诊断报告原文，避免每次重新调用
 *   4. accountId 外键关联 platform_accounts，级联删除避免孤儿记录
 *   5. 每次诊断插入新记录，形成历史趋势（getHealthHistory 查询）
 *
 * 信息时效：截至 2026-07-18
 */
@Entity('account_health_diagnoses')
@Index(['accountId', 'diagnosedAt'])
export class AccountHealthEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'account_id', type: 'varchar' })
  accountId: string;

  @ManyToOne(() => PlatformAccountEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'account_id' })
  account: PlatformAccountEntity;

  /** 综合健康分 0-100 */
  @Column({ name: 'overall_score', type: 'integer' })
  overallScore: number;

  /** 内容维度（发布频率/质量/多样性） */
  @Column({ name: 'content_score', type: 'integer' })
  contentScore: number;

  /** 互动维度（播放/点赞率/评论率/分享率） */
  @Column({ name: 'engagement_score', type: 'integer' })
  engagementScore: number;

  /** 增长维度（粉丝/互动增长） */
  @Column({ name: 'growth_score', type: 'integer' })
  growthScore: number;

  /** 一致性维度（发布规律性/风格一致性） */
  @Column({ name: 'consistency_score', type: 'integer' })
  consistencyScore: number;

  /** 风险维度（违规/降权/封号风险，分数越高越安全） */
  @Column({ name: 'risk_score', type: 'integer' })
  riskScore: number;

  /** AI 生成的诊断报告原文 */
  @Column({ name: 'diagnosis_report', type: 'text', nullable: true })
  diagnosisReport: string | null;

  @Column({ name: 'diagnosed_at', type: 'timestamp' })
  diagnosedAt: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
