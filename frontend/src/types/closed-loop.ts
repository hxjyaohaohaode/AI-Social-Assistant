/**
 * 12 步闭环链路相关类型定义
 * 覆盖：选题规划、审核质检、转化跟进、闭环反馈
 */

// ==================== 选题规划 ====================

export type TopicStatus = 'draft' | 'approved' | 'in_progress' | 'completed' | 'archived';
export type TrafficLevel = 'low' | 'medium' | 'high' | 'viral';

/**
 * 选题来源
 * - manual: 手动创建
 * - ai_recommend: AI 推荐生成
 * - data_insight: 数据洞察自动推送（Task 8.1 链路）
 *
 * 字段对齐后端 TopicEntity.source
 */
export type TopicSource = 'manual' | 'ai_recommend' | 'data_insight';

/**
 * 数据洞察元信息
 * 当 source='data_insight' 时填充，记录洞察来源
 * 字段对齐后端 TopicEntity.insightMeta
 */
export interface TopicInsightMeta {
  sourceContentId?: string;
  sourceContentTitle?: string;
  expectedPlays?: number;
  insightReason?: string;
}

export interface Topic {
  id: string;
  userId: string;
  title: string;
  description: string;
  platform: string;
  contentFormat: string;
  expectedEffect: number;
  difficulty: number;
  differentiation: string;
  targetAudience: string;
  keywords: string[];
  viralAnalysisId: string;
  status: TopicStatus;
  aiReason: string;
  trafficLevel: TrafficLevel;
  /** 选题来源（Task 8.1/8.2），字段对齐后端 TopicEntity.source */
  source?: TopicSource;
  /** 数据洞察元信息（Task 8.1/8.2），字段对齐后端 TopicEntity.insightMeta */
  insightMeta?: TopicInsightMeta | null;
  createdAt: string;
  updatedAt: string;
}

export interface RecommendTopicsParams {
  platform: string;
  industry?: string;
  targetAudience?: string;
  viralAnalysisId?: string;
  count?: number;
}

export interface CreateTopicParams {
  title: string;
  description: string;
  platform: string;
  contentFormat?: string;
  expectedEffect?: number;
  difficulty?: number;
  differentiation?: string;
  targetAudience?: string;
  keywords?: string[];
  viralAnalysisId?: string;
}

export interface UpdateTopicStatusParams {
  status: TopicStatus;
}

export interface TopicListParams {
  platform?: string;
  status?: string;
  keyword?: string;
  /** Task 11.3: 按来源过滤（manual/ai_recommend/data_insight） */
  source?: TopicSource;
  page?: number;
  pageSize?: number;
}

export interface PaginatedTopics {
  items: Topic[];
  total: number;
}

// ==================== 审核质检 ====================

export type ReviewType = 'pre_publish' | 'post_publish' | 'appeal';
export type ReviewStatus =
  | 'pending'
  | 'ai_reviewing'
  | 'ai_passed'
  | 'ai_rejected'
  | 'approved'
  | 'rejected';

/**
 * Task 16.3: 分级审核阶段
 * - first: 初审
 * - second: 复审
 * - final: 终审
 *
 * 字段对齐后端 ReviewStage 类型
 */
export type ReviewStage = 'first' | 'second' | 'final';

/**
 * Task 16.3: 审核阶段历史记录
 * 记录每次阶段变更的详情，支撑审核流程可视化
 *
 * 字段对齐后端 review.service.ts 实际写入的 stageHistory 结构：
 * - action: 'approved' | 'rejected'（过去式，与后端一致）
 * - reviewerId: 审核人 ID
 * - reviewedAt: ISO 时间字符串
 */
export interface ReviewStageHistoryItem {
  stage: ReviewStage;
  action: 'approved' | 'rejected';
  reviewerId?: string;
  comment?: string;
  rejectReason?: string;
  reviewedAt?: string;
  /** 兼容字段：部分历史数据可能使用 timestamp */
  timestamp?: string;
}

export interface ReviewDimensionScore {
  platformCompliance: number;
  brandConsistency: number;
  contentQuality: number;
  differentiation: number;
}

export interface ReviewTask {
  id: string;
  userId: string;
  contentId: string;
  contentTitle: string;
  platform: string;
  reviewType: ReviewType;
  status: ReviewStatus;
  aiScores: ReviewDimensionScore;
  aiTotalScore: number;
  aiComment: string;
  aiReviewedAt: string;
  reviewerId: string;
  reviewerComment: string;
  reviewedAt: string;
  rejectReason: string;
  suggestions: string[];
  /** Task 16.3: 当前审核阶段（初审/复审/终审），字段对齐后端 ReviewTaskEntity.stage */
  stage?: ReviewStage;
  /** Task 16.3: 审核阶段历史记录，字段对齐后端 ReviewTaskEntity.stageHistory */
  stageHistory?: ReviewStageHistoryItem[];
  createdAt: string;
  updatedAt: string;
}

export interface SubmitReviewParams {
  contentId: string;
  contentTitle: string;
  platform: string;
  reviewType: ReviewType;
}

export interface ReviewActionParams {
  comment?: string;
  rejectReason?: string;
  suggestions?: string[];
  /**
   * 回退目标环节（仅当 reject 用作"回退到环节"时填充）
   * - topic: 回退到选题环节
   * - creation: 回退到创作环节
   * - platform_adaptation: 回退到平台适配环节
   *
   * [待后端实测验证] 假设后端 review.controller.ts 的 reject 端点接受此可选字段，
   * 若后端未识别将自动忽略并按普通驳回处理。
   */
  rollbackStage?: 'topic' | 'creation' | 'platform_adaptation';
}

export interface ReviewFunnelStats {
  total: number;
  pending: number;
  aiPassed: number;
  aiRejected: number;
  approved: number;
  rejected: number;
}

// ==================== 转化跟进 ====================

export type FollowUpChannel = 'private_message' | 'phone' | 'email' | 'wechat' | 'other';
export type FollowUpResult =
  | 'pending'
  | 'contacted'
  | 'interested'
  | 'not_interested'
  | 'converted'
  | 'lost'
  | 'follow_up_again';
export type FollowUpPriority = 'low' | 'medium' | 'high' | 'urgent';
export type FollowUpStatus = 'assigned' | 'in_progress' | 'completed' | 'cancelled';

export interface FollowUpTask {
  id: string;
  leadId: string;
  assignedTo: string;
  assignedBy: string;
  followUpChannel: FollowUpChannel;
  recommendedScript: string;
  alternativeScripts: string[];
  actualScript: string;
  result: FollowUpResult;
  notes: string;
  scheduledAt: string;
  completedAt: string;
  nextFollowUpAt: string;
  priority: FollowUpPriority;
  status: FollowUpStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AssignFollowUpParams {
  leadId: string;
  assignedTo: string;
  followUpChannel: FollowUpChannel;
  scheduledAt: string;
  priority: FollowUpPriority;
}

export interface RecordFollowUpParams {
  actualScript?: string;
  result: FollowUpResult;
  notes?: string;
  nextFollowUpAt?: string;
}

export interface GenerateScriptParams {
  leadId: string;
  channel: FollowUpChannel;
  style?: string;
}

export interface FollowUpFunnelStats {
  total: number;
  contacted: number;
  interested: number;
  converted: number;
  lost: number;
  conversionRate: number;
}

// ==================== 闭环反馈 ====================

export interface FeedbackReport {
  date: string;
  platforms: PlatformFeedback[];
  summary: string;
  suggestions: StrategySuggestion[];
}

export interface PlatformFeedback {
  platform: string;
  metrics: {
    views: number;
    likes: number;
    comments: number;
    shares: number;
    leads: number;
    conversions: number;
  };
  topContent: string;
  improvementAreas: string[];
}

export interface StrategySuggestion {
  id: string;
  category: 'content' | 'timing' | 'audience' | 'platform' | 'budget';
  title: string;
  description: string;
  expectedImpact: number;
  priority: 'low' | 'medium' | 'high';
  status: 'pending' | 'applied' | 'rejected';
}
