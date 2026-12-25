/**
 * 舆情监控类型定义（V4 P4 Task 23）。
 *
 * 与后端实体保持一致：
 * - backend/src/modules/sentiment/entities/monitor-keyword.entity.ts
 * - backend/src/modules/sentiment/entities/mention.entity.ts
 *
 * 信息时效：截至 2026-07-15
 */

/** 关键词类别 */
export type KeywordCategory = 'brand' | 'product' | 'competitor' | 'industry' | 'custom';

/** 平台编码 */
export type PlatformCode =
    | 'weibo'
    | 'douyin'
    | 'xiaohongshu'
    | 'zhihu'
    | 'bilibili'
    | 'wechat_oa';

/** 采集策略 */
export type CrawlStrategy = 'api' | 'crawler' | 'hybrid';

/** 情感倾向 */
export type SentimentLabel = 'positive' | 'neutral' | 'negative';

/** 监控关键词 */
export interface MonitorKeywordInfo {
    id: string;
    tenantId: string;
    keyword: string;
    category: KeywordCategory;
    platforms: string[];
    excludeWords: string[];
    isActive: boolean;
    priority: number;
    createdAt: string;
    updatedAt: string;
}

/** 来源平台 */
export interface SourceInfo {
    id: string;
    tenantId: string;
    code: PlatformCode;
    displayName: string;
    iconUrl: string | null;
    crawlStrategy: CrawlStrategy;
    apiConfig: Record<string, unknown>;
    isActive: boolean;
    crawlIntervalSec: number;
    createdAt: string;
    updatedAt: string;
}

/** 提及记录 */
export interface MentionInfo {
    id: string;
    tenantId: string;
    keywordId: string;
    sourceId: string;
    platform: PlatformCode;
    externalId: string;
    authorId: string;
    authorName: string;
    authorFollowers: number;
    authorIsKol: boolean;
    kolScore: number;
    content: string;
    contentUrl: string | null;
    publishedAt: string;
    engagementLikes: number;
    engagementComments: number;
    engagementShares: number;
    hotness: number;
    sentimentScoreId: string | null;
    parentMentionId: string | null;
    createdAt: string;
    updatedAt: string;
}

/** 情感评分 */
export interface SentimentScoreInfo {
    id: string;
    tenantId: string;
    mentionId: string;
    label: SentimentLabel;
    score: number;
    confidence: number;
    aspectKeywords: { positive: string[]; negative: string[] };
    modelUsed: string;
    humanReviewed: boolean;
    reviewedBy: string | null;
    analyzedAt: string;
    createdAt: string;
    updatedAt: string;
}

/** KOL 识别结果 */
export interface KolInfo {
    authorId: string;
    authorName: string;
    platform: PlatformCode;
    followers: number;
    mentions: number;
    kolScore: number;
    avgSentiment: number;
}

/** 传播链路节点 */
export interface PropagationNode {
    mention: MentionInfo;
    depth: number;
    children: PropagationNode[];
}

/** 影响力评估 */
export interface InfluenceEvaluation {
    mentionId: string;
    totalReach: number;
    totalEngagement: number;
    propagationDepth: number;
    propagationBreadth: number;
    kolInvolved: number;
    sentimentDistribution: { positive: number; neutral: number; negative: number };
}

/** 情感分布统计 */
export interface SentimentStats {
    positive: number;
    neutral: number;
    negative: number;
    total: number;
}

/** 平台分布统计 */
export interface PlatformStat {
    platform: string;
    count: number;
}

/** 创建监控关键词请求 */
export interface CreateMonitorKeywordRequest {
    keyword: string;
    category?: KeywordCategory;
    platforms?: string[];
    excludeWords?: string[];
    isActive?: boolean;
    priority?: number;
}

/** 更新监控关键词请求 */
export type UpdateMonitorKeywordRequest = Partial<CreateMonitorKeywordRequest>;

/** 提及查询参数 */
export interface QueryMentionsParams {
    keywordId?: string;
    platform?: PlatformCode;
    sentiment?: SentimentLabel;
    startDate?: string;
    endDate?: string;
    isKol?: boolean;
    page?: number;
    limit?: number;
}

/** 提及列表响应 */
export interface MentionListResponse {
    items: MentionInfo[];
    total: number;
}
