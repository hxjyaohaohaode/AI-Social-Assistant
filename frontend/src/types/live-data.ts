/**
 * 直播数据模块前端类型定义（Task 13 实时大屏 + Task 14 复盘分析）。
 *
 * 与后端实体保持一致：
 * - backend/src/modules/live-data/entities/live-metrics.entity.ts
 * - backend/src/modules/live-data/entities/realtime-event.entity.ts
 * - backend/src/modules/live-data/entities/live-dashboard.entity.ts
 * - backend/src/modules/live-data/entities/live-replay.entity.ts
 * - backend/src/modules/live-data/entities/replay-analysis.entity.ts
 * - backend/src/modules/live-data/dto/live-data.dto.ts
 *
 * 信息截止时间：2026-07-17
 */

// ════════════════════════════════════════════════════
// Task 13 — 实时数据
// ════════════════════════════════════════════════════

/** 实时事件类型 */
export type RealtimeEventType =
    | 'viewer_enter'
    | 'viewer_leave'
    | 'comment'
    | 'like'
    | 'share'
    | 'follow'
    | 'gift'
    | 'order'
    | 'refund'
    | 'alert';

/** 大屏卡片类型 */
export type DashboardCardType = 'metric' | 'trend' | 'funnel' | 'events' | 'ranking';

/** 直播指标快照（LiveMetricsEntity） */
export interface LiveMetrics {
    id: string;
    tenantId: string;
    sessionId: string;
    timestamp: string;
    platform: string;
    onlineCount: number;
    totalViewers: number;
    newFollowers: number;
    likeCount: number;
    commentCount: number;
    shareCount: number;
    gmv: number;
    orderCount: number;
    avgOrderValue: number;
    conversionRate: number;
    interactionRate: number;
    createdAt: string;
    updatedAt: string;
}

/** 实时事件（RealtimeEventEntity） */
export interface RealtimeEvent {
    id: string;
    tenantId: string;
    sessionId: string;
    timestamp: string;
    eventType: RealtimeEventType;
    userId: string | null;
    userNickname: string | null;
    userAvatar: string | null;
    content: string | null;
    productId: string | null;
    orderAmount: number | null;
    platform: string;
    createdAt: string;
    updatedAt: string;
}

/** 大屏卡片布局配置 */
export interface DashboardCard {
    id: string;
    type: DashboardCardType;
    title: string;
    position: [number, number, number, number];
    metricKey?: string;
}

/** 大屏布局配置 */
export interface DashboardLayout {
    cards: DashboardCard[];
}

/** 大屏配置（LiveDashboardEntity） */
export interface LiveDashboard {
    id: string;
    tenantId: string;
    name: string;
    sessionIds: string[] | null;
    layout: DashboardLayout | null;
    isDefault: boolean;
    createdBy: string | null;
    createdAt: string;
    updatedAt: string;
}

// ── 实时数据请求 DTO ──

export interface WriteMetricsRequest {
    sessionId: string;
    platform: string;
    timestamp: string;
    onlineCount: number;
    totalViewers: number;
    newFollowers?: number;
    likeCount?: number;
    commentCount?: number;
    shareCount?: number;
    gmv?: number;
    orderCount?: number;
}

export interface WriteEventRequest {
    sessionId: string;
    platform: string;
    timestamp: string;
    eventType: RealtimeEventType;
    userId?: string;
    userNickname?: string;
    userAvatar?: string;
    content?: string;
    productId?: string;
    orderAmount?: number;
}

export interface CreateDashboardRequest {
    name: string;
    sessionIds?: string[];
    layout?: DashboardLayout;
    isDefault?: boolean;
}

export interface MultiSessionMetricsRequest {
    sessionIds: string[];
}

/** 多直播汇总数据响应 */
export interface MultiSessionMetrics {
    sessionId: string;
    latest: LiveMetrics | null;
}

// ════════════════════════════════════════════════════
// Task 14 — 复盘分析
// ════════════════════════════════════════════════════

/** 复盘状态 */
export type ReplayStatus = 'pending' | 'analyzing' | 'completed';

/** 复盘分析状态 */
export type ReplayAnalysisStatus = 'pending' | 'analyzing' | 'completed' | 'failed';

/** 转化漏斗阶段 */
export interface ConversionFunnelStage {
    name: string;
    count: number;
    rate: number;
}

/** 转化漏斗数据 */
export interface ConversionFunnelData {
    stages: ConversionFunnelStage[];
}

/** 流量曲线采样点 */
export interface TrafficCurvePoint {
    timestamp: string;
    onlineCount: number;
    gmv: number;
    orderCount: number;
}

/** 商品转化明细 */
export interface ProductConversionItem {
    productId: string;
    productName: string;
    clicks: number;
    addToCart: number;
    orders: number;
    gmv: number;
    conversionRate: number;
}

/** 话术效果分析项 */
export interface ScriptEffectItem {
    segmentId: string;
    segmentTitle: string;
    startTime: string;
    endTime: string;
    orders: number;
    gmv: number;
    avgOnline: number;
    score: number;
}

/** 直播复盘（LiveReplayEntity） */
export interface LiveReplay {
    id: string;
    tenantId: string;
    sessionId: string;
    liveStart: string;
    liveEnd: string;
    durationMinutes: number;
    totalGmv: number;
    totalOrders: number;
    avgOrderValue: number;
    totalViewers: number;
    peakOnline: number;
    avgOnline: number;
    newFollowers: number;
    conversionRate: number;
    interactionRate: number;
    refundAmount: number;
    conversionFunnel: ConversionFunnelData | null;
    trafficCurve: TrafficCurvePoint[] | null;
    productConversions: ProductConversionItem[] | null;
    scriptEffectiveness: ScriptEffectItem[] | null;
    status: ReplayStatus;
    createdAt: string;
    updatedAt: string;
}

/** 改进建议优先级 */
export type SuggestionPriority = 'high' | 'medium' | 'low';

/** 改进建议类别 */
export type SuggestionCategory = 'script' | 'product' | 'operation' | 'traffic';

/** 改进建议项 */
export interface ImprovementSuggestion {
    title: string;
    description: string;
    priority: SuggestionPriority;
    category: SuggestionCategory;
    steps?: string[];
    expectedBenefit?: string;
}

/** 历史对比维度 */
export interface HistoryComparisonDimension {
    name: string;
    currentValue: number;
    previousValue: number;
    changeRate: number;
}

/** 历史对比 */
export interface HistoryComparison {
    previousReplayId: string;
    dimensions: HistoryComparisonDimension[];
}

/** 同类对比指标 */
export interface PeerComparisonMetric {
    name: string;
    current: number;
    average: number;
    top: number;
}

/** 同类对比 */
export interface PeerComparison {
    averageGmv: number;
    topGmv: number;
    percentile: number;
    metrics: PeerComparisonMetric[];
}

/** 复盘分析（ReplayAnalysisEntity） */
export interface ReplayAnalysis {
    id: string;
    tenantId: string;
    replayId: string;
    sessionId: string;
    summary: string | null;
    strengths: string[] | null;
    weaknesses: string[] | null;
    opportunities: string[] | null;
    suggestions: ImprovementSuggestion[] | null;
    historyComparison: HistoryComparison | null;
    peerComparison: PeerComparison | null;
    aiModel: string | null;
    analysisDurationMs: number;
    status: ReplayAnalysisStatus;
    errorMessage: string | null;
    createdAt: string;
    updatedAt: string;
}

// ── 复盘请求 DTO ──

export interface GenerateReplayRequest {
    sessionId: string;
    force?: boolean;
}

export interface ReplayListResponse {
    items: LiveReplay[];
    total: number;
}

// ── 显示标签映射 ──

export const REALTIME_EVENT_TYPE_LABELS: Record<RealtimeEventType, string> = {
    viewer_enter: '进入直播间',
    viewer_leave: '离开直播间',
    comment: '评论',
    like: '点赞',
    share: '分享',
    follow: '关注',
    gift: '礼物',
    order: '下单',
    refund: '退款',
    alert: '异常告警',
};

export const DASHBOARD_CARD_TYPE_LABELS: Record<DashboardCardType, string> = {
    metric: '指标卡',
    trend: '趋势图',
    funnel: '漏斗图',
    events: '事件流',
    ranking: '排行榜',
};

export const REPLAY_STATUS_LABELS: Record<ReplayStatus, string> = {
    pending: '待分析',
    analyzing: '分析中',
    completed: '已完成',
};

export const REPLAY_ANALYSIS_STATUS_LABELS: Record<ReplayAnalysisStatus, string> = {
    pending: '待分析',
    analyzing: '分析中',
    completed: '已完成',
    failed: '分析失败',
};

export const SUGGESTION_PRIORITY_LABELS: Record<SuggestionPriority, string> = {
    high: '高优先级',
    medium: '中优先级',
    low: '低优先级',
};

export const SUGGESTION_CATEGORY_LABELS: Record<SuggestionCategory, string> = {
    script: '话术优化',
    product: '商品策略',
    operation: '运营改进',
    traffic: '投流优化',
};
