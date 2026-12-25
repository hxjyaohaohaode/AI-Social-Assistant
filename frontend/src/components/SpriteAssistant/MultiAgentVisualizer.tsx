import React, { useState, useCallback } from 'react';
import { Check, AlertCircle, Loader, ChevronDown, ChevronRight, Circle } from 'lucide-react';

/**
 * Task 24.3: 多智能体工作流可视化（内联步骤卡片）
 *
 * 设计意图：
 * - 在聊天消息流中内联展示工作流执行进度（非弹窗）
 * - 当前节点高亮（主色背景 + 脉冲动画）
 * - 已完成节点灰化（opacity 0.6 + 勾号图标）
 * - 失败节点红色边框 + 错误信息
 * - 可展开查看每个节点的输入输出
 *
 * 视觉规范遵循：
 * - Spring 物理动画：cubic-bezier(0.22, 1, 0.36, 1)
 * - 玻璃质感容器：backdrop-filter blur(20px) + rgba(250,249,247,0.78)
 * - 纸张质感背景：极细微纹理
 * - 无边框设计（规范 7.1）
 * - 无 Emoji 图标（规范 5.1），使用 lucide-react SVG
 */

/** 节点状态（与后端 NodeStatus 对齐） */
export type WorkflowNodeStatus = 'pending' | 'running' | 'completed' | 'failed' | 'skipped';

/** 工作流节点展示数据 */
export interface WorkflowNodeView {
    id: string;
    name: string;
    role: string;
    status: WorkflowNodeStatus;
    output?: unknown;
    error?: string;
    startedAt?: string;
    completedAt?: string;
    retries: number;
}

/** 工作流展示数据 */
export interface WorkflowView {
    id: string;
    name: string;
    nodes: WorkflowNodeView[];
    status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
    startedAt: string;
    completedAt: string | null;
}

interface MultiAgentVisualizerProps {
    workflow: WorkflowView;
    /** 节点重试回调（可选） */
    onRetryNode?: (nodeId: string) => void;
}

/** 节点状态图标 */
const NodeStatusIcon: React.FC<{ status: WorkflowNodeStatus }> = ({ status }) => {
    switch (status) {
        case 'completed':
            return <Check size={13} strokeWidth={2.5} color="#5B8C7A" />;
        case 'running':
            return <Loader size={13} strokeWidth={2.5} color="#4A6FA5" className="sprite-wf-spin" />;
        case 'failed':
            return <AlertCircle size={13} strokeWidth={2.5} color="#E85D5D" />;
        case 'skipped':
            return <Circle size={13} strokeWidth={1.5} color="#B0B0B5" />;
        default:
            return <Circle size={13} strokeWidth={1.5} color="#D0D0D5" />;
    }
};

/** 单节点行 */
const NodeRow: React.FC<{
    node: WorkflowNodeView;
    onRetry: () => void;
}> = ({ node, onRetry }) => {
    const [expanded, setExpanded] = useState(false);

    const toggleExpand = useCallback(() => {
        setExpanded((prev) => !prev);
    }, []);

    const isRunning = node.status === 'running';
    const isFailed = node.status === 'failed';
    const isCompleted = node.status === 'completed';
    const hasOutput = node.output !== undefined && node.output !== null;

    return (
        <div
            style={{
                borderRadius: 8,
                padding: '8px 10px',
                marginBottom: 4,
                background: isRunning
                    ? 'rgba(74, 111, 165, 0.08)'
                    : isFailed
                        ? 'rgba(232, 93, 93, 0.06)'
                        : 'transparent',
                border: isFailed ? '1px solid rgba(232, 93, 93, 0.3)' : '1px solid transparent',
                opacity: isCompleted ? 0.65 : 1,
                transition: 'all 250ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
        >
            <div
                style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: hasOutput || isFailed ? 'pointer' : 'default' }}
                onClick={hasOutput || isFailed ? toggleExpand : undefined}
                role={hasOutput || isFailed ? 'button' : undefined}
                aria-expanded={expanded}
            >
                <NodeStatusIcon status={node.status} />
                <span
                    style={{
                        fontSize: 13,
                        fontWeight: isRunning ? 600 : 400,
                        color: isRunning ? '#4A6FA5' : isFailed ? '#E85D5D' : '#1A1A1E',
                        flex: 1,
                    }}
                >
                    {node.name}
                </span>
                {node.retries > 0 && (
                    <span style={{ fontSize: 11, color: '#B0B0B5' }}>
                        重试 {node.retries} 次
                    </span>
                )}
                {isFailed && (
                    <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); onRetry(); }}
                        style={{
                            fontSize: 11,
                            padding: '2px 8px',
                            borderRadius: 4,
                            border: '1px solid rgba(74, 111, 165, 0.2)',
                            background: 'transparent',
                            color: '#4A6FA5',
                            cursor: 'pointer',
                        }}
                    >
                        重试
                    </button>
                )}
                {hasOutput && (expanded ? <ChevronDown size={13} color="#B0B0B5" /> : <ChevronRight size={13} color="#B0B0B5" />)}
            </div>

            {isFailed && node.error && !expanded && (
                <div style={{ fontSize: 11, color: '#E85D5D', marginTop: 4, paddingLeft: 21 }}>
                    {node.error}
                </div>
            )}

            {expanded && (hasOutput || isFailed) && (
                <div
                    style={{
                        marginTop: 6,
                        padding: 8,
                        borderRadius: 6,
                        background: 'rgba(247, 248, 250, 0.6)',
                        fontSize: 12,
                        color: '#5A5A5E',
                        fontFamily: 'monospace',
                        whiteSpace: 'pre-wrap',
                        wordBreak: 'break-all',
                        maxHeight: 160,
                        overflow: 'auto',
                    }}
                >
                    {isFailed && node.error ? `错误: ${node.error}` : JSON.stringify(node.output, null, 2)}
                </div>
            )}
        </div>
    );
};

const MultiAgentVisualizer: React.FC<MultiAgentVisualizerProps> = ({ workflow, onRetryNode }) => {
    const overallStatus = workflow.status;
    const statusLabel: Record<typeof overallStatus, string> = {
        pending: '等待中',
        running: '执行中',
        completed: '已完成',
        failed: '执行失败',
        cancelled: '已取消',
    };

    return (
        <div
            className="sprite-wf-card"
            role="region"
            aria-label={`工作流: ${workflow.name}`}
            style={{
                borderRadius: 12,
                padding: 12,
                background: 'rgba(250, 249, 247, 0.78)',
                backdropFilter: 'blur(20px)',
                WebkitBackdropFilter: 'blur(20px)',
                boxShadow: '0 2px 8px rgba(26, 26, 30, 0.06)',
            }}
        >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: '#1A1A1E' }}>
                    {workflow.name}
                </span>
                <span
                    style={{
                        fontSize: 11,
                        padding: '2px 8px',
                        borderRadius: 10,
                        background: overallStatus === 'running'
                            ? 'rgba(74, 111, 165, 0.12)'
                            : overallStatus === 'completed'
                                ? 'rgba(91, 140, 122, 0.12)'
                                : overallStatus === 'failed'
                                    ? 'rgba(232, 93, 93, 0.12)'
                                    : 'rgba(176, 176, 181, 0.12)',
                        color: overallStatus === 'running'
                            ? '#4A6FA5'
                            : overallStatus === 'completed'
                                ? '#5B8C7A'
                                : overallStatus === 'failed'
                                    ? '#E85D5D'
                                    : '#B0B0B5',
                    }}
                >
                    {statusLabel[overallStatus]}
                </span>
            </div>

            <div role="list">
                {workflow.nodes.map((node) => (
                    <div key={node.id} role="listitem">
                        <NodeRow
                            node={node}
                            onRetry={() => onRetryNode?.(node.id)}
                        />
                    </div>
                ))}
            </div>
        </div>
    );
};

export default MultiAgentVisualizer;
