/**
 * 直播电商模块前端类型定义（Task 12 商品 / Task 15 投流 / Task 16 主播）。
 *
 * 与后端实体保持一致：
 * - backend/src/modules/live-commerce/entities/live-product.entity.ts
 * - backend/src/modules/live-commerce/entities/product-group.entity.ts
 * - backend/src/modules/live-commerce/entities/ad-campaign.entity.ts
 * - backend/src/modules/live-commerce/entities/ad-report.entity.ts
 * - backend/src/modules/live-commerce/entities/anchor.entity.ts
 * - backend/src/modules/live-commerce/entities/anchor-schedule.entity.ts
 * - backend/src/modules/live-commerce/entities/anchor-performance.entity.ts
 * - backend/src/modules/live-commerce/dto/live-commerce.dto.ts
 *
 * 信息截止时间：2026-07-17
 */

// ════════════════════════════════════════════════════
// Task 12 — 商品管理
// ════════════════════════════════════════════════════

/** 商品库存状态 */
export type ProductStockStatus = 'in_stock' | 'low_stock' | 'out_of_stock' | 'discontinued';

/** 商品排序策略 */
export type SortStrategyType = 'profit' | 'stock' | 'conversion' | 'mixed';

/** 商品分组类型 */
export type ProductGroupType = 'category' | 'price_range' | 'main_promotion';

/** 价格策略（优惠券/满减/组合优惠等） */
export interface PriceStrategy {
    couponValue?: number;
    couponThreshold?: number;
    fullReduction?: Array<{ threshold: number; discount: number }>;
    comboDiscount?: Array<{ qty: number; discount: number }>;
    seckillPrice?: number;
    seckillStart?: string;
    seckillEnd?: string;
}

/** 直播商品（LiveProductEntity） */
export interface LiveProduct {
    id: string;
    tenantId: string;
    name: string;
    skuCode: string | null;
    category: string | null;
    description: string | null;
    imageUrl: string | null;
    imageUrls: string[] | null;
    purchaseUrl: string | null;
    originalPrice: number;
    livePrice: number;
    costPrice: number | null;
    stockQty: number;
    stockThreshold: number;
    stockStatus: ProductStockStatus;
    priceStrategy: PriceStrategy | null;
    salesCount: number;
    conversionRate: number;
    sortStrategy: SortStrategyType;
    sortWeight: number;
    isMainPromotion: boolean;
    sessionId: string | null;
    groupIds: string[] | null;
    createdBy: string | null;
    createdAt: string;
    updatedAt: string;
}

/** 自动分组过滤规则 */
export interface ProductFilterRule {
    categories?: string[];
    priceRange?: [number, number];
    onlyMainPromotion?: boolean;
    stockStatus?: string[];
}

/** 商品分组（ProductGroupEntity） */
export interface ProductGroup {
    id: string;
    tenantId: string;
    name: string;
    groupType: ProductGroupType;
    description: string | null;
    productIds: string[] | null;
    filterRule: ProductFilterRule | null;
    sortWeight: number;
    sessionId: string | null;
    createdBy: string | null;
    createdAt: string;
    updatedAt: string;
}

// ── 商品请求 DTO ──

export interface CreateLiveProductRequest {
    name: string;
    skuCode?: string;
    category?: string;
    description?: string;
    imageUrl?: string;
    imageUrls?: string[];
    purchaseUrl?: string;
    originalPrice: number;
    livePrice: number;
    costPrice?: number;
    stockQty: number;
    stockThreshold?: number;
    priceStrategy?: PriceStrategy;
    sortStrategy?: SortStrategyType;
    isMainPromotion?: boolean;
    sessionId?: string;
    groupIds?: string[];
}

export interface UpdateLiveProductRequest extends Partial<Omit<CreateLiveProductRequest, 'name'>> {
    name?: string;
    stockStatus?: ProductStockStatus;
}

export interface CreateProductGroupRequest {
    name: string;
    groupType: ProductGroupType;
    description?: string;
    productIds?: string[];
    filterRule?: ProductFilterRule;
    sortWeight?: number;
    sessionId?: string;
}

export interface SortProductsRequest {
    strategy: SortStrategyType;
    sessionId?: string;
}

export interface RestockRequest {
    qty: number;
    remark?: string;
}

export interface AdjustBudgetRequest {
    budgetDaily: number;
    reason?: string;
}

export interface ProductListResponse {
    items: LiveProduct[];
    total: number;
}

// ════════════════════════════════════════════════════
// Task 15 — 投流策略
// ════════════════════════════════════════════════════

/** 投放平台 */
export type AdPlatformType = 'qianchuan' | 'cinin' | 'other';

/** 投放阶段（四阶段策略） */
export type AdStageType = 'cold_start' | 'burst' | 'sustain' | 'finish';

/** 广告状态 */
export type AdStatus = 'pending' | 'running' | 'paused' | 'ended' | 'failed';

/** 出价类型 */
export type BidType = 'manual' | 'auto' | 'target_roas';

/** 报告粒度 */
export type AdReportGranularity = 'realtime' | 'hourly' | 'daily';

/** 四阶段策略配置 */
export interface StageStrategyConfig {
    cold_start?: {
        durationMin: number;
        budgetRatio: number;
        bidMultiplier: number;
    };
    burst?: {
        durationMin: number;
        budgetRatio: number;
        targetRoas: number;
    };
    sustain?: {
        durationMin: number;
        budgetRatio: number;
        targetRoas: number;
    };
    finish?: {
        durationMin: number;
        budgetRatio: number;
    };
}

/** 广告投放计划（AdCampaignEntity） */
export interface AdCampaign {
    id: string;
    tenantId: string;
    name: string;
    platform: AdPlatformType;
    platformAccountId: string | null;
    platformAdvertiserId: string | null;
    sessionId: string | null;
    stage: AdStageType;
    status: AdStatus;
    budgetDaily: number;
    budgetTotal: number;
    bidType: BidType;
    bidAmount: number;
    targetRoas: number;
    stageStrategy: StageStrategyConfig | null;
    stopLossRoas: number;
    autoOptimize: boolean;
    startAt: string | null;
    endAt: string | null;
    platformCampaignId: string | null;
    createdBy: string | null;
    createdAt: string;
    updatedAt: string;
}

/** 投放报告（AdReportEntity） */
export interface AdReport {
    id: string;
    tenantId: string;
    campaignId: string;
    timestamp: string;
    granularity: AdReportGranularity;
    cost: number;
    impressions: number;
    clicks: number;
    conversions: number;
    gmv: number;
    ctr: number;
    cvr: number;
    cpc: number;
    cpa: number;
    roi: number;
    cpm: number;
    createdAt: string;
    updatedAt: string;
}

// ── 投流请求 DTO ──

export interface CreateAdCampaignRequest {
    name: string;
    platform: AdPlatformType;
    platformAccountId?: string;
    platformAdvertiserId?: string;
    sessionId?: string;
    stage?: AdStageType;
    budgetDaily: number;
    budgetTotal?: number;
    bidType?: BidType;
    bidAmount?: number;
    targetRoas?: number;
    stageStrategy?: StageStrategyConfig;
    stopLossRoas?: number;
    autoOptimize?: boolean;
    startAt?: string;
    endAt?: string;
}

export interface UpdateAdCampaignRequest extends Partial<Omit<CreateAdCampaignRequest, 'name' | 'platform'>> {
    name?: string;
    status?: AdStatus;
    platformCampaignId?: string;
}

export interface CampaignListResponse {
    items: AdCampaign[];
    total: number;
}

// ════════════════════════════════════════════════════
// Task 16 — 主播管理
// ════════════════════════════════════════════════════

/** 主播等级 */
export type AnchorLevel = 'junior' | 'intermediate' | 'senior' | 'expert';

/** 主播状态 */
export type AnchorStatus = 'active' | 'inactive' | 'on_leave' | 'terminated';

/** 排班状态 */
export type ScheduleStatus = 'scheduled' | 'live' | 'completed' | 'cancelled' | 'missed';

/** 绩效统计周期 */
export type PerformancePeriod = 'session' | 'daily' | 'weekly' | 'monthly';

/** 阶梯激励配置 */
export interface IncentiveConfig {
    tiers: Array<{
        threshold: number;
        bonus: number;
        description?: string;
    }>;
    enableRankingBonus: boolean;
    rankingBonus?: Array<{
        rank: number;
        bonus: number;
    }>;
}

/** 主播实体（AnchorEntity） */
export interface Anchor {
    id: string;
    tenantId: string;
    name: string;
    nickname: string | null;
    avatarUrl: string | null;
    phone: string | null;
    expertiseCategories: string[] | null;
    expertisePlatforms: string[] | null;
    style: string | null;
    level: AnchorLevel;
    status: AnchorStatus;
    joinedAt: string | null;
    totalGmv: number;
    totalOrders: number;
    totalLiveMinutes: number;
    avgConversionRate: number;
    avgOrderValue: number;
    incentiveConfig: IncentiveConfig | null;
    remark: string | null;
    createdBy: string | null;
    createdAt: string;
    updatedAt: string;
}

/** 主播排班（AnchorScheduleEntity） */
export interface AnchorSchedule {
    id: string;
    tenantId: string;
    anchorId: string;
    sessionId: string | null;
    startTime: string;
    endTime: string;
    plannedMinutes: number;
    actualMinutes: number;
    status: ScheduleStatus;
    remark: string | null;
    createdBy: string | null;
    createdAt: string;
    updatedAt: string;
}

/** 主播绩效（AnchorPerformanceEntity） */
export interface AnchorPerformance {
    id: string;
    tenantId: string;
    anchorId: string;
    scheduleId: string | null;
    sessionId: string | null;
    period: PerformancePeriod;
    periodStart: string;
    periodEnd: string;
    gmv: number;
    orderCount: number;
    avgOrderValue: number;
    conversionRate: number;
    liveMinutes: number;
    interactionCount: number;
    newFollowers: number;
    rankNo: number;
    incentiveAmount: number;
    incentivePaid: boolean;
    incentivePaidAt: string | null;
    createdAt: string;
    updatedAt: string;
}

// ── 主播请求 DTO ──

export interface CreateAnchorRequest {
    name: string;
    nickname?: string;
    avatarUrl?: string;
    phone?: string;
    expertiseCategories?: string[];
    expertisePlatforms?: string[];
    style?: string;
    level?: AnchorLevel;
    status?: AnchorStatus;
    joinedAt?: string;
    incentiveConfig?: IncentiveConfig;
    remark?: string;
}

export interface UpdateAnchorRequest extends Partial<Omit<CreateAnchorRequest, 'name'>> {
    name?: string;
}

export interface CreateAnchorScheduleRequest {
    anchorId: string;
    sessionId?: string;
    startTime: string;
    endTime: string;
    remark?: string;
}

export interface PayIncentiveRequest {
    performanceIds: string[];
}

export interface AnchorListResponse {
    items: Anchor[];
    total: number;
}

export interface PerformanceListResponse {
    items: AnchorPerformance[];
    total: number;
}

export interface PayIncentiveResult {
    success: string[];
    failed: Array<{ id: string; reason: string }>;
}

// ── 显示标签映射 ──

export const PRODUCT_STOCK_STATUS_LABELS: Record<ProductStockStatus, string> = {
    in_stock: '库存充足',
    low_stock: '库存预警',
    out_of_stock: '已售罄',
    discontinued: '已下架',
};

export const SORT_STRATEGY_LABELS: Record<SortStrategyType, string> = {
    profit: '利润优先',
    stock: '库存优先',
    conversion: '转化优先',
    mixed: '混合策略',
};

export const PRODUCT_GROUP_TYPE_LABELS: Record<ProductGroupType, string> = {
    category: '品类分组',
    price_range: '价格区间',
    main_promotion: '主推商品',
};

export const AD_PLATFORM_LABELS: Record<AdPlatformType, string> = {
    qianchuan: '巨量千川',
    cinin: '磁力金牛',
    other: '其他平台',
};

export const AD_STAGE_LABELS: Record<AdStageType, string> = {
    cold_start: '冷启动',
    burst: '爆量',
    sustain: '续航',
    finish: '收尾',
};

export const AD_STATUS_LABELS: Record<AdStatus, string> = {
    pending: '待启动',
    running: '投放中',
    paused: '已暂停',
    ended: '已结束',
    failed: '投放失败',
};

export const ANCHOR_LEVEL_LABELS: Record<AnchorLevel, string> = {
    junior: '初级',
    intermediate: '中级',
    senior: '高级',
    expert: '专家',
};

export const ANCHOR_STATUS_LABELS: Record<AnchorStatus, string> = {
    active: '在职',
    inactive: '离职',
    on_leave: '休假',
    terminated: '已终止',
};

export const SCHEDULE_STATUS_LABELS: Record<ScheduleStatus, string> = {
    scheduled: '已排期',
    live: '直播中',
    completed: '已完成',
    cancelled: '已取消',
    missed: '已缺席',
};

export const PERFORMANCE_PERIOD_LABELS: Record<PerformancePeriod, string> = {
    session: '单场',
    daily: '日',
    weekly: '周',
    monthly: '月',
};
