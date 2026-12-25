import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Brain, TrendingUp, Sparkles, Loader2, ThumbsUp, ThumbsDown } from 'lucide-react';
import type { LearningProgress, PreferenceRule } from './types';
import { getLearningProgress, triggerFeedbackLearn } from '@/services/sprite-assistant';

/**
 * Task 29: 反馈学习面板
 *
 * 设计意图：展示用户反馈学习进度、偏好规则、学习曲线。
 *
 * 视觉规范（界面设计规范.md）：
 * - 2.2 纯硬色禁令：进度条使用 #4A6FA5 / #6FAF9B
 * - 4.5 极简扁平质感：进度条 + 列表
 * - 6.2 Spring 动画：cubic-bezier(0.34, 1.56, 0.64, 1)
 * - 7.1 无边框设计
 *
 * 学习曲线：纯 SVG 折线图（14 天 likes/dislikes 趋势）
 */
interface FeedbackLearningPanelProps {
    visible: boolean;
}

/** 规则来源标签 */
const RULE_SOURCE_LABELS: Record<PreferenceRule['source'], string> = {
    length: '篇幅偏好',
    format: '格式偏好',
    data: '数据偏好',
    stepwise: '步骤偏好',
    tone: '语气偏好',
};

/** 学习曲线 SVG 子组件 */
const LearningCurve: React.FC<{ data: LearningProgress['learningCurve'] }> = ({ data }) => {
    const chartWidth = 280;
    const chartHeight = 80;
    const padding = 20;
    const innerWidth = chartWidth - padding * 2;
    const innerHeight = chartHeight - padding * 2;

    const maxVal = useMemo(() => {
        const allVals = data.flatMap((d) => [d.likes, d.dislikes]);
        return Math.max(1, ...allVals);
    }, [data]);

    if (data.length === 0) return null;

    // 计算折线坐标
    const points = data.map((d, i) => {
        const x = padding + (data.length === 1 ? innerWidth / 2 : (innerWidth / (data.length - 1)) * i);
        const yLikes = padding + innerHeight - (d.likes / maxVal) * innerHeight;
        const yDislikes = padding + innerHeight - (d.dislikes / maxVal) * innerHeight;
        return { x, yLikes, yDislikes };
    });

    const likesPath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.yLikes.toFixed(1)}`).join(' ');
    const dislikesPath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.yDislikes.toFixed(1)}`).join(' ');

    return (
        <svg viewBox={`0 0 ${chartWidth} ${chartHeight}`} width="100%" height={chartHeight} role="img" aria-label="学习曲线">
            {/* 基线 */}
            <line x1={padding} y1={padding + innerHeight} x2={padding + innerWidth} y2={padding + innerHeight} stroke="rgba(26, 26, 30, 0.08)" strokeWidth="1" />
            <line x1={padding} y1={padding} x2={padding} y2={padding + innerHeight} stroke="rgba(26, 26, 30, 0.08)" strokeWidth="1" />

            {/* likes 折线 */}
            <path d={likesPath} fill="none" stroke="#6FAF9B" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
            {points.map((p, i) => (
                <circle key={`l${i}`} cx={p.x} cy={p.yLikes} r="2" fill="#6FAF9B" />
            ))}

            {/* dislikes 折线 */}
            <path d={dislikesPath} fill="none" stroke="#E85D5D" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
            {points.map((p, i) => (
                <circle key={`d${i}`} cx={p.x} cy={p.yDislikes} r="2" fill="#E85D5D" />
            ))}

            {/* 图例 */}
            <g transform={`translate(${padding + 4}, ${padding + 4})`}>
                <circle cx="4" cy="4" r="3" fill="#6FAF9B" />
                <text x="10" y="7" fill="#6B6A66" fontSize="8">赞</text>
                <circle cx="34" cy="4" r="3" fill="#E85D5D" />
                <text x="40" y="7" fill="#6B6A66" fontSize="8">踩</text>
            </g>
        </svg>
    );
};

const FeedbackLearningPanel: React.FC<FeedbackLearningPanelProps> = ({ visible }) => {
    const [progress, setProgress] = useState<LearningProgress | null>(null);
    const [loading, setLoading] = useState(false);
    const [learning, setLearning] = useState(false);
    const [error, setError] = useState<string | null>(null);

    /** 加载学习进度 */
    const loadProgress = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await getLearningProgress();
            setProgress(res.data || null);
        } catch {
            setError('加载学习进度失败');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (visible) void loadProgress();
    }, [visible, loadProgress]);

    /** 触发学习 */
    const handleLearn = useCallback(async () => {
        setLearning(true);
        setError(null);
        try {
            await triggerFeedbackLearn();
            await loadProgress();
        } catch {
            setError('学习失败，请稍后重试');
        } finally {
            setLearning(false);
        }
    }, [loadProgress]);

    if (!visible) return null;

    const learnedPct = progress && progress.totalFeedback > 0
        ? Math.round((progress.learnedCount / progress.totalFeedback) * 100)
        : 0;

    return (
        <div className="sprite-feedback-panel" role="region" aria-label="反馈学习">
            {/* 学习进度概览 */}
            <div className="sprite-feedback-overview">
                <div className="sprite-feedback-overview-header">
                    <Brain size={14} strokeWidth={2} style={{ color: '#4A6FA5' }} />
                    <span className="sprite-feedback-overview-title">学习进度</span>
                    <button
                        type="button"
                        className="sprite-feedback-learn-btn"
                        onClick={() => void handleLearn()}
                        disabled={learning || !progress || progress.totalFeedback === 0}
                        title="从反馈中提取偏好规则"
                    >
                        {learning ? (
                            <Loader2 size={11} strokeWidth={2} className="sprite-feedback-spin" />
                        ) : (
                            <Sparkles size={11} strokeWidth={2} />
                        )}
                        <span>{learning ? '学习中...' : '立即学习'}</span>
                    </button>
                </div>

                {error && <div className="sprite-feedback-error">{error}</div>}

                {loading ? (
                    <div className="sprite-feedback-loading">
                        <Loader2 size={14} strokeWidth={2} className="sprite-feedback-spin" style={{ color: '#4A6FA5' }} />
                        <span>加载中...</span>
                    </div>
                ) : progress ? (
                    <>
                        {/* 进度条 */}
                        <div className="sprite-feedback-progress-block">
                            <div className="sprite-feedback-progress-label">
                                <span>已学习 {progress.learnedCount} / {progress.totalFeedback} 条反馈</span>
                                <span>{learnedPct}%</span>
                            </div>
                            <div className="sprite-feedback-progress-bar">
                                <div
                                    className="sprite-feedback-progress-fill"
                                    style={{ width: `${learnedPct}%` }}
                                />
                            </div>
                        </div>

                        {/* 统计数字 */}
                        <div className="sprite-feedback-stats">
                            <div className="sprite-feedback-stat">
                                <ThumbsUp size={12} strokeWidth={2} style={{ color: '#6FAF9B' }} />
                                <span className="sprite-feedback-stat-num" style={{ color: '#6FAF9B' }}>{progress.likeCount}</span>
                                <span className="sprite-feedback-stat-label">点赞</span>
                            </div>
                            <div className="sprite-feedback-stat">
                                <ThumbsDown size={12} strokeWidth={2} style={{ color: '#E85D5D' }} />
                                <span className="sprite-feedback-stat-num" style={{ color: '#E85D5D' }}>{progress.dislikeCount}</span>
                                <span className="sprite-feedback-stat-label">点踩</span>
                            </div>
                        </div>
                    </>
                ) : (
                    <div className="sprite-feedback-empty">暂无学习数据，请先对助手回复进行反馈</div>
                )}
            </div>

            {/* 偏好规则列表 */}
            {progress && progress.preferenceRules.length > 0 && (
                <div className="sprite-feedback-rules-section">
                    <div className="sprite-feedback-section-title">
                        <TrendingUp size={12} strokeWidth={2} style={{ color: '#6FAF9B' }} />
                        <span>已习得偏好（{progress.preferenceRules.length}）</span>
                    </div>
                    <ul className="sprite-feedback-rules-list">
                        {progress.preferenceRules.map((rule) => {
                            const confPct = Math.round(rule.confidence * 100);
                            return (
                                <li key={rule.id} className="sprite-feedback-rule">
                                    <div className="sprite-feedback-rule-header">
                                        <span className="sprite-feedback-rule-source">
                                            {RULE_SOURCE_LABELS[rule.source] || rule.source}
                                        </span>
                                        <span className="sprite-feedback-rule-confidence">{confPct}%</span>
                                    </div>
                                    <div className="sprite-feedback-rule-desc">{rule.description}</div>
                                    <div className="sprite-feedback-rule-bar">
                                        <div
                                            className="sprite-feedback-rule-bar-fill"
                                            style={{ width: `${confPct}%` }}
                                        />
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            )}

            {/* 学习曲线 */}
            {progress && progress.learningCurve.length > 0 && (
                <div className="sprite-feedback-curve-section">
                    <div className="sprite-feedback-section-title">
                        <TrendingUp size={12} strokeWidth={2} style={{ color: '#4A6FA5' }} />
                        <span>近 14 天反馈趋势</span>
                    </div>
                    <LearningCurve data={progress.learningCurve} />
                </div>
            )}
        </div>
    );
};

export default FeedbackLearningPanel;
