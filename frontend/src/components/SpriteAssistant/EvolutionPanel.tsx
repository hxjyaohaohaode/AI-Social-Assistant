import React, { useMemo } from 'react';
import { Dropdown } from 'antd';
import type { MenuProps } from 'antd';
import { TrendingUp } from 'lucide-react';
import { CAPABILITY_MATRIX, STORAGE_KEYS, safeReadJSON } from './constants';
import type { EvolutionProgress } from './types';

/**
 * 任务20：自我进化展示
 *
 * 设计意图：助手头部"进化"图标按钮，点击显示：
 * - 当前能力清单（含熟练度进度条）
 * - 学习进度（已学习反馈条数）
 * - 能力提升历史
 *
 * 数据来源：localStorage 持久化的反馈计数与能力熟练度
 * 熟练度根据已学习反馈条数估算（每条反馈 +1 熟练度，上限 100）
 */
interface EvolutionPanelProps {
    /** 已学习反馈条数（由 useChatEngine 传入） */
    learnedCount: number;
}

const EvolutionPanel: React.FC<EvolutionPanelProps> = ({ learnedCount }) => {
    const progress = useMemo<EvolutionProgress>(() => {
        const stored = safeReadJSON<EvolutionProgress>(STORAGE_KEYS.evolution, {
            learnedFeedbackCount: 0,
            capabilities: CAPABILITY_MATRIX.slice(0, 6).map((c, i) => ({
                id: c.id,
                label: c.label,
                proficiency: Math.min(100, 30 + i * 8),
            })),
            history: [
                {
                    id: 'h1',
                    date: Date.now() - 86400000 * 3,
                    description: '上线意图识别能力',
                },
                {
                    id: 'h2',
                    date: Date.now() - 86400000 * 1,
                    description: '增强数据查询准确率',
                },
            ],
        });
        // 同步最新反馈条数
        stored.learnedFeedbackCount = Math.max(stored.learnedFeedbackCount, learnedCount);
        // 反馈每条提升 1 点熟练度（分布到前 6 项）
        const boost = Math.floor(learnedCount / 6);
        stored.capabilities = stored.capabilities.map((c) => ({
            ...c,
            proficiency: Math.min(100, c.proficiency + boost),
        }));
        return stored;
    }, [learnedCount]);

    const menuItems = useMemo<NonNullable<MenuProps['items']>>(() => {
        return [
            {
                key: 'evolution',
                label: (
                    <div className="sprite-evolution-panel">
                        <div className="sprite-evolution-header">
                            <strong style={{ fontSize: 13, color: '#1A1A1E' }}>能力进化</strong>
                            <span className="sprite-evolution-count">
                                已学习 {progress.learnedFeedbackCount} 条反馈
                            </span>
                        </div>
                        {progress.capabilities.map((cap) => (
                            <div key={cap.id} className="sprite-evolution-cap">
                                <div className="sprite-evolution-cap-label">
                                    <span>{cap.label}</span>
                                    <span>{cap.proficiency}%</span>
                                </div>
                                <div className="sprite-evolution-progress">
                                    <div
                                        className="sprite-evolution-progress-bar"
                                        style={{ width: `${cap.proficiency}%` }}
                                    />
                                </div>
                            </div>
                        ))}
                        {progress.history.length > 0 && (
                            <div className="sprite-evolution-history">
                                {progress.history.map((h) => (
                                    <div key={h.id} className="sprite-evolution-history-item">
                                        <span>{h.description}</span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                ),
            },
        ];
    }, [progress]);

    return (
        <Dropdown
            menu={{ items: menuItems }}
            trigger={['click']}
            placement="bottomRight"
            getPopupContainer={() => document.getElementById('sprite-dropdown-portal') || document.body}
            overlayClassName="sprite-evolution-overlay"
        >
            <button
                type="button"
                className="sprite-toolbar-button"
                title="自我进化"
                aria-label="查看能力进化"
                aria-haspopup="menu"
            >
                <TrendingUp size={16} strokeWidth={1.75} />
            </button>
        </Dropdown>
    );
};

export default EvolutionPanel;
