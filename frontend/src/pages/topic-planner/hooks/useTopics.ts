/**
 * 选题规划页 - 数据加载与状态管理钩子。
 *
 * 设计意图：
 *   将数据加载逻辑（选题列表/采集热点/数据洞察/历史选题）从主组件中抽离，
 *   使主组件专注于布局与交互。所有 loadXxx 函数均带错误兜底与 loading 状态。
 *
 * 后端接口：
 *   - GET /api/topics          选题列表
 *   - GET /api/topics/insight  数据洞察选题
 *   - GET /api/topics?source=  按来源查询（Task 11.3）
 *   - GET /api/collection/recent  最近采集内容
 */

import { useCallback, useEffect, useState } from 'react';
import { App } from 'antd';
import {
    listTopics,
    getInsightBasedTopics,
    listTopicsBySource,
} from '@/services/topic-planner';
import { getRecentCollectionContents } from '@/services/collection';
import type { CollectedContent } from '@/services/collection';
import type { Topic, TopicListParams, TopicSource } from '@/types/closed-loop';

/** useTopics 钩子返回值 */
export interface UseTopicsResult {
    /** 当前选题列表 */
    topics: Topic[];
    topicsLoading: boolean;
    loadTopics: () => Promise<void>;

    /** 数据驱动建议（数据洞察选题） */
    insightTopics: Topic[];
    insightLoading: boolean;
    loadInsightTopics: () => Promise<void>;

    /** 最近采集热点 */
    recentCollections: CollectedContent[];
    collectionsLoading: boolean;
    loadRecentCollections: () => Promise<void>;

    /** 历史选题（按 source 过滤） */
    historyTopics: Topic[];
    historyLoading: boolean;
    loadHistoryTopics: (source: TopicSource | '') => Promise<void>;
}

/**
 * 选题数据加载钩子
 *
 * 使用方式：
 *   const { topics, loadTopics, ... } = useTopics();
 */
export const useTopics = (): UseTopicsResult => {
    const { message } = App.useApp();

    const [topics, setTopics] = useState<Topic[]>([]);
    const [topicsLoading, setTopicsLoading] = useState(false);

    const [insightTopics, setInsightTopics] = useState<Topic[]>([]);
    const [insightLoading, setInsightLoading] = useState(false);

    const [recentCollections, setRecentCollections] = useState<CollectedContent[]>([]);
    const [collectionsLoading, setCollectionsLoading] = useState(false);

    const [historyTopics, setHistoryTopics] = useState<Topic[]>([]);
    const [historyLoading, setHistoryLoading] = useState(false);

    const loadTopics = useCallback(async () => {
        setTopicsLoading(true);
        try {
            const params: TopicListParams = { page: 1, pageSize: 50 };
            const result = await listTopics(params);
            setTopics(result.data?.items || []);
        } catch {
            message.error('加载选题列表失败');
        } finally {
            setTopicsLoading(false);
        }
    }, [message]);

    const loadRecentCollections = useCallback(async () => {
        setCollectionsLoading(true);
        try {
            const result = await getRecentCollectionContents(10);
            setRecentCollections(result.data?.items ?? []);
        } catch {
            setRecentCollections([]);
        } finally {
            setCollectionsLoading(false);
        }
    }, []);

    const loadInsightTopics = useCallback(async () => {
        setInsightLoading(true);
        try {
            const result = await getInsightBasedTopics({ page: 1, pageSize: 20 });
            setInsightTopics(result.data?.items ?? []);
        } catch {
            setInsightTopics([]);
        } finally {
            setInsightLoading(false);
        }
    }, []);

    /**
     * Task 11.3: 加载历史选题（按 source 过滤）
     *
     * 设计意图：当 source 为空时返回全部来源的选题；否则按指定来源过滤
     */
    const loadHistoryTopics = useCallback(async (source: TopicSource | '') => {
        setHistoryLoading(true);
        try {
            const result = source
                ? await listTopicsBySource(source, { page: 1, pageSize: 50 })
                : await listTopics({ page: 1, pageSize: 50 });
            setHistoryTopics(result.data?.items ?? []);
        } catch {
            setHistoryTopics([]);
        } finally {
            setHistoryLoading(false);
        }
    }, []);

    useEffect(() => {
        loadTopics();
        loadRecentCollections();
        loadInsightTopics();
    }, [loadTopics, loadRecentCollections, loadInsightTopics]);

    return {
        topics,
        topicsLoading,
        loadTopics,
        insightTopics,
        insightLoading,
        loadInsightTopics,
        recentCollections,
        collectionsLoading,
        loadRecentCollections,
        historyTopics,
        historyLoading,
        loadHistoryTopics,
    };
};
