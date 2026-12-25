/**
 * useDashboardMetrics — 可拖拽看板数据获取 Hook（任务2.4）
 *
 * 功能：
 *   - 并行拉取 4 维度（content/platform/customer/ai）metrics
 *   - 30 秒轮询（任务2.4 spec）— 复用 usePolling
 *   - 加载态管理（首次加载骨架屏）
 *   - 失败时返回 error 状态，由 UI 层展示错误（严禁回退到 mock 数据）
 *   - 按 cardId 索引，供 DraggableDashboard 直接消费
 *
 * 数据契约来源：services/analytics.ts → getDashboardMetrics
 *   后端返回 DashboardMetricsResponse：
 *     - metrics: MetricValue[]      （big-number 数据）
 *     - trends?: TrendPoint[]       （trend 数据，可选）
 *     - ranking?: RankingItem[]     （ranking 数据，可选）
 *     - heatmap?: HeatmapCell[]     （heatmap 数据，可选）
 *     - progress?: { title, percent, subtitle }  （progress-ring 数据，可选）
 *
 * 项目硬约束：严禁 mock 数据/模拟成功（项目最高优先级禁令）
 * 信息时效：截至 2026-07-20
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getDashboardMetrics } from '@/services/analytics';
import { usePolling } from '@/hooks/usePolling';
import { useWebSocketStore } from '@/store/useWebSocketStore';
import type {
    CardData,
    CardConfig,
    DashboardMetricsResponse,
    MetricDimension,
} from '../components/draggable/types';
import { DEFAULT_CARDS } from '../components/draggable/defaultLayout';

/** 30 秒轮询间隔（任务2.4 spec） */
const POLL_INTERVAL_MS = 30_000;

/** 2026-08-23 实时联动接线：analytics_realtime 推送驱动的最小刷新间隔（节流防高频） */
const REALTIME_THROTTLE_MS = 5_000;

/** 维度列表（避免每次渲染重建数组） */
const DIMENSIONS: MetricDimension[] = ['content', 'platform', 'customer', 'ai'];

/**
 * 类型守护：校验后端响应是否符合 DashboardMetricsResponse 结构。
 *
 * 设计意图：
 *   - services/analytics.ts 中 getDashboardMetrics 返回 unknown 类型，
 *     此处做运行时校验，避免类型不安全导致 UI 渲染崩溃
 *   - 仅校验关键字段（dimension + metrics 数组），其他字段为可选
 */
function isMetricsResponse(payload: unknown): payload is DashboardMetricsResponse {
    if (typeof payload !== 'object' || payload === null) return false;
    const p = payload as Record<string, unknown>;
    if (typeof p.dimension !== 'string') return false;
    if (!Array.isArray(p.metrics)) return false;
    return true;
}

/** 按 cardId 索引的卡片数据 */
export type CardDataMap = Record<string, CardData>;

/**
 * 将后端 metrics 响应转换为对应卡片的渲染数据。
 *
 * 设计意图：
 *   - 按 cardType 选择对应字段（metrics/trends/ranking/heatmap/progress）
 *   - 字段缺失时返回 null，由 Card 组件展示空状态（而非随机生成假数据）
 *   - 不再使用 Math.random() 等假数据生成（项目硬约束）
 */
function buildCardData(config: CardConfig, resp: DashboardMetricsResponse): CardData | null {
    switch (config.cardType) {
        case 'big-number':
            return { cardType: 'big-number', metrics: resp.metrics ?? [] };
        case 'trend': {
            if (!resp.trends || resp.trends.length === 0) return null;
            return {
                cardType: 'trend',
                title: config.title,
                points: resp.trends,
                color: '#4A6FA5',
            };
        }
        case 'progress-ring': {
            if (!resp.progress) return null;
            return {
                cardType: 'progress-ring',
                title: resp.progress.title || config.title,
                percent: resp.progress.percent,
                subtitle: resp.progress.subtitle,
            };
        }
        case 'ranking': {
            if (!resp.ranking || resp.ranking.length === 0) return null;
            return { cardType: 'ranking', title: config.title, items: resp.ranking };
        }
        case 'heatmap': {
            if (!resp.heatmap || resp.heatmap.length === 0) return null;
            return { cardType: 'heatmap', title: config.title, cells: resp.heatmap };
        }
        default:
            return null;
    }
}

export interface UseDashboardMetricsResult {
    cardDataMap: CardDataMap;
    loading: boolean;
    /** 全部维度均加载失败时为 true，由 UI 层展示错误态 + 重试按钮 */
    error: boolean;
    refresh: () => Promise<void>;
}

export function useDashboardMetrics(): UseDashboardMetricsResult {
    const [cardDataMap, setCardDataMap] = useState<CardDataMap>({});
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);
    // 2026-08-23 实时联动接线：上次推送刷新时间戳（简单阈值节流）
    const lastRealtimeAtRef = useRef(0);

    const fetchAll = useCallback(async () => {
            // refresh 时也显示 loading 态，让用户感知到正在重试
            setLoading(true);
        try {
            // 并行拉取 4 维度数据，单个维度失败不影响其他维度
            const responses = await Promise.allSettled(
                DIMENSIONS.map((dim) => getDashboardMetrics(dim)),
            );

            // 维度 → 响应数据 映射表（仅保留成功且通过类型守护的响应）
            const dimToResp = new Map<MetricDimension, DashboardMetricsResponse>();
            let successCount = 0;
            responses.forEach((res, idx) => {
                if (res.status !== 'fulfilled') return;
                // 后端响应体在 axios 拦截器中已解包为 data 字段
                const payload = (res.value as { data?: unknown }).data ?? res.value;
                if (!isMetricsResponse(payload)) return;
                dimToResp.set(DIMENSIONS[idx], payload);
                successCount += 1;
            });

            // 全部失败时设置 error 状态，UI 展示错误 + 重试（严禁回退 mock）
            if (successCount === 0) {
                setError(true);
                setCardDataMap({});
                return;
            }

            // 按卡片配置组装数据
            const next: CardDataMap = {};
            DEFAULT_CARDS.forEach((config) => {
                const resp = dimToResp.get(config.dimension);
                if (!resp) return;
                const cardData = buildCardData(config, resp);
                if (cardData) {
                    next[config.id] = cardData;
                }
            });
            setCardDataMap(next);
            setError(false);
        } catch {
            // 兜底：未知异常时设置 error 状态，绝不回退 mock
            setError(true);
            setCardDataMap({});
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void fetchAll();
    }, [fetchAll]);

    // 30 秒轮询（任务2.4 spec）——保留作为兜底
    usePolling(fetchAll, { interval: POLL_INTERVAL_MS, enabled: true });

    // 2026-08-23 实时联动接线：analytics_realtime 推送 → 节流(5s)刷新看板指标；
    // mount 订阅、unmount 退订，与上方轮询互不干扰（推送即时 + 轮询兜底）
    useEffect(() => {
        const unsubscribe = useWebSocketStore
            .getState()
            .onServerEvent('analytics_realtime', () => {
                const now = Date.now();
                if (now - lastRealtimeAtRef.current < REALTIME_THROTTLE_MS) return;
                lastRealtimeAtRef.current = now;
                void fetchAll();
            });
        return unsubscribe;
    }, [fetchAll]);

    return { cardDataMap, loading, error, refresh: fetchAll };
}
