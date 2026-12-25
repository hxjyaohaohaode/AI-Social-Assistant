﻿﻿﻿﻿﻿﻿﻿import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * 选题规划实体
 * 承载选题推荐、预期效果评估、创作难度、差异化策略等信息
 * 支撑 12 步闭环中「选题规划」环节的数据持久化
 */
@Entity('topics')
export class TopicEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id' })
  userId: string;

  /** 选题标题 */
  @Column()
  title: string;

  /** 选题描述/切入点 */
  @Column({ type: 'text' })
  description: string;

  /** 目标平台（抖音/小红书/微信视频号/B站） */
  @Column({ type: 'varchar' })
  platform: string;

  /** 内容形式（短视频/图文/直播切片等） */
  @Column({ name: 'content_format', default: 'short_video', type: 'varchar' })
  contentFormat: string;

  /** 预期效果评分 1-10 */
  @Column({ name: 'expected_effect', type: 'float', default: 0 })
  expectedEffect: number;

  /** 创作难度评分 1-10（10 为最难） */
  @Column({ name: 'difficulty', type: 'float', default: 5 })
  difficulty: number;

  /** 差异化策略描述 */
  @Column({ type: 'text', nullable: true })
  differentiation: string;

  /** 目标受众描述 */
  @Column({ name: 'target_audience', type: 'varchar', nullable: true })
  targetAudience: string;

  /** 核心关键词 */
  @Column({ type: 'simple-array', default: '' })
  keywords: string[];

  /** 关联的爆款分析 ID（可选，来自 viral-replicator） */
  @Column({ name: 'viral_analysis_id', type: 'varchar', nullable: true })
  viralAnalysisId: string;

  /** 选题状态 */
  @Column({
    type: 'varchar',
    default: 'draft',
  })
  status: 'draft' | 'approved' | 'in_progress' | 'completed' | 'archived';

  /** AI 推荐理由 */
  @Column({ name: 'ai_reason', type: 'text', nullable: true })
  aiReason: string;

  /** 预估流量等级 */
  @Column({ name: 'traffic_level', default: 'medium', type: 'varchar' })
  trafficLevel: 'low' | 'medium' | 'high' | 'viral';

  /**
   * 选题来源
   * - manual: 手动创建
   * - ai_recommend: AI 推荐生成
   * - data_insight: 数据洞察自动推送（Task 8.1 链路）
   * - agent_feedback: 智能体基于反馈数据生成（Task 4.3 双向挂接，agent→loop 方向）
   *
   * 设计意图：标记选题来源，支撑 Task 8.2「选题策划页展示数据驱动建议」按来源筛选展示
   */
  @Column({ type: 'varchar', default: 'manual' })
  source: 'manual' | 'ai_recommend' | 'data_insight' | 'agent_feedback';

  /**
   * 智能体血缘元信息（Task 4.3：agent→loop 方向）
   * 当 source='agent_feedback' 时填充，记录智能体触发链路：
   * - tool: 触发工具名（如 create_topic_from_feedback）
   * - traceId: 工具调用链路 ID（与 sprite 交互审计同源）
   * - sourceTopicId: 反馈数据来源选题 ID
   * - sourceHotScore / sourceFeedback: 触发时的反馈快照（热度/互动指标）
   */
  @Column({ name: 'agent_meta', type: 'simple-json', nullable: true })
  agentMeta: {
    tool?: string;
    traceId?: string;
    sourceTopicId?: string;
    sourceHotScore?: number;
    sourceFeedback?: Record<string, unknown>;
  } | null;

  /**
   * 数据洞察关联字段
   * 当 source='data_insight' 时填充，记录洞察元信息：
   * - sourceContentId: 触发洞察的热门内容 ID
   * - sourceContentTitle: 热门内容标题
   * - expectedPlays: 基于历史数据的预期播放量
   * - insightReason: 洞察生成原因（如"播放量高于均值 1.5 倍"）
   */
  @Column({ name: 'insight_meta', type: 'simple-json', nullable: true })
  insightMeta: {
    sourceContentId?: string;
    sourceContentTitle?: string;
    expectedPlays?: number;
    insightReason?: string;
  } | null;

  /**
   * 反馈回哺热度分（Task 4.1 主闭环最后一跳：feedback-loop 汇聚写回）
   * 计算口径：已发布内容回收指标的归一化综合分（互动量与互动率加权），
   * 0 表示尚无回收数据；供选题排序与复盘参考。
   */
  @Column({ name: 'hot_score', type: 'float', default: 0 })
  hotScore: number;

  /**
   * 反馈汇聚快照（Task 4.1 主闭环：feedback-loop 每次回写时落库）
   * 记录聚合窗口内的总量指标与汇聚时间，保证回哺可追溯、可审计。
   */
  @Column({ name: 'feedback_meta', type: 'simple-json', nullable: true })
  feedbackMeta: {
    contentCount?: number;
    views?: number;
    likes?: number;
    comments?: number;
    shares?: number;
    avgEngagementRate?: number;
    syncedAt?: string;
  } | null;

  /**
   * 最近一次反馈回写时间（Task 4.1 主闭环）
   */
  @Column({ name: 'last_feedback_at', type: 'timestamp', nullable: true })
  lastFeedbackAt: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
