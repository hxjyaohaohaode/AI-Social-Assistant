/**
 * 品牌健康度类型定义（V4 P4 Task 26）。
 *
 * 与后端实体保持一致：
 * - backend/src/modules/brand-health/entities/*.entity.ts
 *
 * 信息时效：截至 2026-07-15
 */

import type { SentimentStats } from './monitor';

/** 评分周期 */
export type ScorePeriod = 'daily' | 'weekly' | 'monthly' | 'quarterly';

/** 健康度指标类型 */
export type MetricType =
    | 'sentiment_index'
    | 'mention_volume'
    | 'engagement_rate'
    | 'reach'
    | 'share_of_voice'
    | 'net_sentiment';

/** NPS 调研状态 */
export type NpsStatus = 'draft' | 'active' | 'paused' | 'completed' | 'archived';

/** NPS 问题类型 */
export type NpsQuestionType = 'nps_score' | 'open_question' | 'multiple_choice' | 'rating';

/** NPS 受访者类型 */
export type NpsRespondentType = 'promoter' | 'passive' | 'detractor';

/** 排名类型 */
export type RankingType = 'reputation' | 'sentiment' | 'mention_volume' | 'engagement';

/** 排名周期 */
export type RankingPeriod = 'weekly' | 'monthly' | 'quarterly';

/** 品牌评分维度 */
export interface BrandScoreDimensions {
    sentiment: number;
    hotness: number;
    kol: number;
    reach: number;
    engagement: number;
}

/** 品牌评分 */
export interface BrandScoreInfo {
    id: string;
    tenantId: string;
    period: ScorePeriod;
    periodStart: string;
    periodEnd: string;
    totalScore: number;
    positiveRatio: number;
    negativeRatio: number;
    neutralRatio: number;
    totalMentions: number;
    dimensionScores: BrandScoreDimensions;
    yoyChange: number | null;
    momChange: number | null;
    grade: string | null;
    createdAt: string;
    updatedAt: string;
}

/** 健康度指标 */
export interface HealthMetricInfo {
    id: string;
    tenantId: string;
    type: MetricType;
    metricValue: number;
    recordedAt: string;
    yoyChange: number | null;
    momChange: number | null;
    notes: string | null;
    createdAt: string;
    updatedAt: string;
}

/** NPS 问题 */
export interface NpsQuestion {
    id: string;
    type: NpsQuestionType;
    title: string;
    required: boolean;
    options?: string[];
}

/** NPS 调研 */
export interface NpsSurveyInfo {
    id: string;
    tenantId: string;
    title: string;
    description: string | null;
    status: NpsStatus;
    questions: NpsQuestion[];
    targetAudience: {
        platforms: string[];
        tags: string[];
        sampleSize: number;
    };
    responseCount: number;
    npsScore: number | null;
    promoterRatio: number | null;
    passiveRatio: number | null;
    detractorRatio: number | null;
    startedAt: string | null;
    endedAt: string | null;
    createdAt: string;
    updatedAt: string;
}

/** NPS 响应 */
export interface NpsResponseInfo {
    id: string;
    tenantId: string;
    surveyId: string;
    userId: string | null;
    score: number;
    respondentType: NpsRespondentType;
    answers: Record<string, string | string[]>;
    platform: string | null;
    submittedAt: string;
    createdAt: string;
    updatedAt: string;
}

/** 行业排名竞品 */
export interface IndustryCompetitor {
    brand: string;
    rank: number;
    score: number;
    change: number;
}

/** 排名趋势点 */
export interface RankingTrendPoint {
    period: string;
    rank: number;
}

/** 行业排名 */
export interface IndustryRankingInfo {
    id: string;
    tenantId: string;
    industry: string;
    type: RankingType;
    period: RankingPeriod;
    periodStart: string;
    selfRank: number;
    selfScore: number;
    totalBrands: number;
    competitors: IndustryCompetitor[];
    rankChange: number;
    trend: RankingTrendPoint[];
    createdAt: string;
    updatedAt: string;
}

/** 品牌健康度看板 */
export interface BrandHealthDashboard {
    currentScore: BrandScoreInfo | null;
    recentScores: BrandScoreInfo[];
    metrics: HealthMetricInfo[];
    activeNpsSurvey: NpsSurveyInfo | null;
    rankings: IndustryRankingInfo[];
    sentimentStats: SentimentStats;
}

/** 评分计算统计输入 */
export interface ScoreCalculationStats {
    positive: number;
    neutral: number;
    negative: number;
    total: number;
    avgHotness: number;
    kolCount: number;
    totalReach: number;
    avgEngagement: number;
}

/** 评分计算请求 */
export interface CalculateScoreRequest {
    period: ScorePeriod;
    periodStart: string;
    periodEnd: string;
    stats: ScoreCalculationStats;
}

/** 评分查询参数 */
export interface QueryBrandScoresParams {
    period?: ScorePeriod;
    startDate?: string;
    endDate?: string;
}

/** 创建 NPS 调研请求 */
export interface CreateNpsSurveyRequest {
    title: string;
    description?: string;
    status?: NpsStatus;
    questions: NpsQuestion[];
    targetAudience: {
        platforms: string[];
        tags: string[];
        sampleSize: number;
    };
}

/** 更新 NPS 调研请求 */
export type UpdateNpsSurveyRequest = Partial<CreateNpsSurveyRequest>;

/** 提交 NPS 响应请求 */
export interface SubmitNpsResponseRequest {
    surveyId: string;
    userId?: string;
    score: number;
    answers?: Record<string, string | string[]>;
    platform?: string;
}

/** 创建行业排名请求 */
export interface CreateIndustryRankingRequest {
    industry: string;
    type: RankingType;
    period: RankingPeriod;
    periodStart: string;
    selfRank: number;
    selfScore: number;
    totalBrands: number;
    competitors?: IndustryCompetitor[];
    rankChange?: number;
    trend?: RankingTrendPoint[];
}

/** 排名查询参数 */
export interface QueryRankingsParams {
    industry?: string;
    type?: RankingType;
    period?: RankingPeriod;
}

/** 健康度指标查询参数 */
export interface QueryMetricsParams {
    type?: MetricType;
    startDate?: string;
    endDate?: string;
}

/** 记录指标请求 */
export interface RecordMetricRequest {
    type: MetricType;
    value: number;
    notes?: string;
}
