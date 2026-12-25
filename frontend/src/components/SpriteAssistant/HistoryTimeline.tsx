import React, { useState, useEffect, useCallback } from 'react';
import { Search, ChevronDown, ChevronUp, History, Loader2 } from 'lucide-react';
import type { TimelineGroup, TimelineEntry, ActionType, HistorySearchResult } from './types';
import { getTimeline, searchHistory } from '@/services/sprite-assistant';

/**
 * Task 28: 历史回溯审计面板
 *
 * 设计意图：展示用户交互历史的时间轴，支持自然语言搜索。
 *
 * 视觉规范（界面设计规范.md）：
 * - 4.7 纸张质感：时间轴背景极细微纹理
 * - 6.2 Spring 动画：展开/收起使用 cubic-bezier(0.34, 1.56, 0.64, 1)
 * - 7.1 无边框设计：通过竖线 + 圆点界定时间轴
 *
 * 数据流：
 * - 初始加载 getTimeline 获取按日期分组的时间轴
 * - 搜索框输入后调用 searchHistory 自然语言查询
 * - 点击条目展开/收起详情
 */
interface HistoryTimelineProps {
    visible: boolean;
}

/** 操作类型颜色映射 */
const ACTION_COLORS: Record<ActionType, string> = {
    query: '#4A6FA5',
    create: '#6FAF9B',
    operate: '#D4A574',
    analyze: '#6B8DBF',
};

/** 操作类型标签 */
const ACTION_LABELS: Record<ActionType, string> = {
    query: '查询',
    create: '创建',
    operate: '操作',
    analyze: '分析',
};

/** 格式化时间戳为 HH:mm */
function formatTime(iso: string): string {
    const d = new Date(iso);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** 格式化日期为 M月D日 周X */
function formatDate(iso: string): string {
    const d = new Date(iso);
    const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    return `${d.getMonth() + 1}月${d.getDate()}日 ${weekdays[d.getDay()]}`;
}

const HistoryTimeline: React.FC<HistoryTimelineProps> = ({ visible }) => {
    const [groups, setGroups] = useState<TimelineGroup[]>([]);
    const [loading, setLoading] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [searching, setSearching] = useState(false);
    const [searchResult, setSearchResult] = useState<HistorySearchResult | null>(null);
    const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
    const [error, setError] = useState<string | null>(null);

    /** 加载时间轴 */
    const loadTimeline = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await getTimeline();
            setGroups(res.data || []);
        } catch {
            setError('加载历史失败');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (visible) void loadTimeline();
    }, [visible, loadTimeline]);

    /** 自然语言搜索 */
    const handleSearch = useCallback(async () => {
        const q = searchQuery.trim();
        if (!q) {
            setSearchResult(null);
            return;
        }
        setSearching(true);
        setError(null);
        try {
            const res = await searchHistory(q);
            setSearchResult(res.data || null);
        } catch {
            setError('搜索失败，请稍后重试');
        } finally {
            setSearching(false);
        }
    }, [searchQuery]);

    /** 展开/收起条目 */
    const toggleExpand = useCallback((id: string) => {
        setExpandedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }, []);

    /** 渲染单条时间轴条目 */
    const renderEntry = (entry: TimelineEntry): React.ReactNode => {
        const isExpanded = expandedIds.has(entry.id);
        const color = ACTION_COLORS[entry.actionType] || '#8E8D89';
        const label = ACTION_LABELS[entry.actionType] || entry.actionType;
        const hasDetails = entry.output.length > 80 || Object.keys(entry.metadata).length > 0;

        return (
            <li key={entry.id} className="sprite-timeline-entry" role="listitem">
                <div className="sprite-timeline-dot" style={{ background: color }} />
                <div
                    className={`sprite-timeline-content ${isExpanded ? 'is-expanded' : ''}`}
                    onClick={() => hasDetails && toggleExpand(entry.id)}
                    role={hasDetails ? 'button' : undefined}
                    tabIndex={hasDetails ? 0 : undefined}
                    onKeyDown={(e) => {
                        if (hasDetails && (e.key === 'Enter' || e.key === ' ')) {
                            e.preventDefault();
                            toggleExpand(entry.id);
                        }
                    }}
                >
                    <div className="sprite-timeline-entry-header">
                        <span className="sprite-timeline-time">{formatTime(entry.timestamp)}</span>
                        <span className="sprite-timeline-action-tag" style={{ color, background: `${color}14` }}>
                            {label}
                        </span>
                        {entry.durationMs > 0 && <span className="sprite-timeline-duration">{entry.durationMs}ms</span>}
                        {hasDetails && (
                            <span className="sprite-timeline-chevron">
                                {isExpanded ? <ChevronUp size={12} strokeWidth={2} /> : <ChevronDown size={12} strokeWidth={2} />}
                            </span>
                        )}
                    </div>
                    <div className="sprite-timeline-input">{entry.input}</div>
                    {isExpanded && (
                        <div className="sprite-timeline-detail">
                            <div className="sprite-timeline-output">
                                <span className="sprite-timeline-detail-label">回复</span>
                                <span>{entry.output}</span>
                            </div>
                            {Object.keys(entry.metadata).length > 0 && (
                                <div className="sprite-timeline-meta">
                                    <span className="sprite-timeline-detail-label">元数据</span>
                                    <code>{JSON.stringify(entry.metadata)}</code>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </li>
        );
    };

    if (!visible) return null;

    return (
        <div className="sprite-timeline-panel" role="region" aria-label="历史回溯">
            {/* 搜索栏 */}
            <div className="sprite-timeline-search">
                <Search size={13} strokeWidth={2} style={{ color: '#8E8D89', flexShrink: 0 }} />
                <input
                    type="text"
                    className="sprite-timeline-search-input"
                    placeholder="搜索历史，如「上周三我让你做了什么」"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleSearch();
                    }}
                    aria-label="搜索历史"
                />
                {searching ? (
                    <Loader2 size={13} strokeWidth={2} className="sprite-timeline-spin" style={{ color: '#4A6FA5' }} />
                ) : (
                    <button
                        type="button"
                        className="sprite-timeline-search-btn"
                        onClick={() => void handleSearch()}
                        disabled={!searchQuery.trim()}
                        aria-label="搜索"
                    >
                        搜索
                    </button>
                )}
            </div>

            {error && <div className="sprite-timeline-error">{error}</div>}

            {/* 搜索结果 */}
            {searchResult && (
                <div className="sprite-timeline-search-result">
                    <div className="sprite-timeline-search-meta">
                        <History size={11} strokeWidth={2} />
                        <span>找到 {searchResult.items.length} 条匹配</span>
                        <button
                            type="button"
                            className="sprite-timeline-clear-search"
                            onClick={() => {
                                setSearchResult(null);
                                setSearchQuery('');
                            }}
                        >
                            清除
                        </button>
                    </div>
                    <ul className="sprite-timeline-list">
                        {searchResult.items.slice(0, 20).map(renderEntry)}
                    </ul>
                </div>
            )}

            {/* 时间轴（非搜索模式下） */}
            {!searchResult && (
                <div className="sprite-timeline-body">
                    {loading ? (
                        <div className="sprite-timeline-loading">
                            <Loader2 size={16} strokeWidth={2} className="sprite-timeline-spin" style={{ color: '#4A6FA5' }} />
                            <span>加载历史...</span>
                        </div>
                    ) : groups.length === 0 ? (
                        <div className="sprite-timeline-empty">暂无历史记录</div>
                    ) : (
                        groups.map((group) => (
                            <div key={group.date} className="sprite-timeline-group">
                                <div className="sprite-timeline-date-header">{formatDate(group.date)}</div>
                                <ul className="sprite-timeline-list">
                                    {group.entries.slice(0, 50).map(renderEntry)}
                                </ul>
                            </div>
                        ))
                    )}
                </div>
            )}
        </div>
    );
};

export default HistoryTimeline;
