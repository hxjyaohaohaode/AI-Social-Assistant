import React from 'react';
import { Trash2, Clock } from 'lucide-react';
import { MEMORY_TYPE_LABELS } from './constants';

/** 记忆项数据结构 */
export interface MemoryItem {
    id: string;
    content: string;
    memoryType: string;
    importance: number;
    createdAt: string;
    score?: number;
}

/**
 * 单条记忆卡片（从 MemoryPanel.tsx 抽离）
 *
 * 设计规范合规：
 * - 极轻微半透明背景（rgba(74,111,165,0.03)）
 * - 主色左侧 3px 竖线
 * - Spring 动画过渡
 * - Lucide SVG 图标（Trash2 / Clock）
 */
interface MemoryItemCardProps {
    memory: MemoryItem;
    onDelete: (id: string) => void;
    springTransition: string;
}

const MemoryItemCard: React.FC<MemoryItemCardProps> = ({ memory, onDelete, springTransition }) => {
    return (
        <div
            style={{
                background: 'rgba(74,111,165,0.03)',
                borderRadius: 8,
                padding: '8px 10px',
                borderLeft: '3px solid var(--sprite-primary, #4A6FA5)',
                transition: springTransition,
            }}
        >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <span style={{ fontSize: 11, color: 'rgba(26,26,30,0.55)', flexShrink: 0 }}>
                    {MEMORY_TYPE_LABELS[memory.memoryType] || memory.memoryType}
                </span>
                <button
                    type="button"
                    onClick={() => onDelete(memory.id)}
                    aria-label="删除记忆"
                    style={{
                        border: 'none',
                        background: 'transparent',
                        cursor: 'pointer',
                        padding: 2,
                        display: 'flex',
                        opacity: 0.5,
                    }}
                >
                    <Trash2 size={11} strokeWidth={1.5} color="rgba(232,93,93,0.8)" />
                </button>
            </div>
            <div style={{ fontSize: 12, color: '#1A1A1E', lineHeight: 1.5, marginTop: 4 }}>
                {memory.content}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 4 }}>
                <Clock size={10} strokeWidth={1.5} color="rgba(26,26,30,0.35)" />
                <span style={{ fontSize: 10, color: 'rgba(26,26,30,0.35)' }}>
                    {new Date(memory.createdAt).toLocaleDateString('zh-CN')}
                </span>
                {memory.score !== undefined && (
                    <span style={{ fontSize: 10, color: 'rgba(74,111,165,0.6)', marginLeft: 'auto' }}>
                        相关度 {(memory.score * 100).toFixed(0)}%
                    </span>
                )}
            </div>
        </div>
    );
};

export default MemoryItemCard;
