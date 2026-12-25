import React, { useState, useCallback } from 'react';
import { Select, Tag, App, Empty, Spin } from 'antd';
import {
    getRouteStrategies,
    updateRouteStrategy,
    type RouteStrategyEntry,
    type TaskType,
    type Provider,
} from '@/services/model-config';

/**
 * 路由策略可视化
 *
 * 功能：
 * - 任务类型 → 主模型 + 备份模型
 * - 拖拽配置：拖拽 Provider 到任务类型
 * - 优先级策略：低成本 / 高质量 / 平衡
 * - 可视化连线（任务类型 → Provider）
 *
 * 设计依据：规范 7.1 无边框 + 规范 6.2 Spring 动画
 */

const TASK_LABELS: Record<TaskType, string> = {
    chat: '对话',
    coding: '编程',
    image: '图像',
    video: '视频',
    tts: 'TTS',
    asr: 'ASR',
    multimodal: '多模态',
};

const PRIORITY_OPTIONS = [
    { value: 'low_cost', label: '低成本' },
    { value: 'high_quality', label: '高质量' },
    { value: 'balanced', label: '平衡' },
];

interface RouteStrategyProps {
    providers: Provider[];
}

const RouteStrategy: React.FC<RouteStrategyProps> = ({ providers }) => {
    const { message } = App.useApp();
    const [strategies, setStrategies] = useState<RouteStrategyEntry[]>([]);
    const [loading, setLoading] = useState(false);
    const [dragOverTask, setDragOverTask] = useState<TaskType | null>(null);

    const fetchStrategies = useCallback(async () => {
        setLoading(true);
        try {
            const res = await getRouteStrategies();
            setStrategies(res.data || []);
        } catch {
            // 后端未对接：初始化空策略，让用户手动配置
            setStrategies(
                (Object.keys(TASK_LABELS) as TaskType[]).map((tt) => ({
                    taskType: tt,
                    primaryModelId: '',
                    fallbackModelIds: [],
                    priority: 'balanced',
                })),
            );
        } finally {
            setLoading(false);
        }
    }, []);

    React.useEffect(() => {
        fetchStrategies();
    }, [fetchStrategies]);

    const allModels = React.useMemo(
        () => providers.flatMap((p) => p.models.map((m) => ({ ...m, providerName: p.name }))),
        [providers],
    );

    const modelOptions = allModels.map((m) => ({
        label: `${m.providerName} / ${m.name}`,
        value: m.id,
    }));

    const handleUpdate = async (taskType: TaskType, patch: Partial<RouteStrategyEntry>) => {
        const next = strategies.map((s) =>
            s.taskType === taskType ? { ...s, ...patch } : s,
        );
        setStrategies(next);
        try {
            await updateRouteStrategy(taskType, patch);
            message.success('路由策略已更新');
        } catch {
            message.warning('保存失败（后端可能未对接），仅本地生效');
        }
    };

    /** 拖拽：从 Provider 列表拖拽到任务类型 */
    const handleDrop = (e: React.DragEvent, taskType: TaskType) => {
        e.preventDefault();
        setDragOverTask(null);
        const modelId = e.dataTransfer.getData('text/model-id');
        if (!modelId) return;
        const target = strategies.find((s) => s.taskType === taskType);
        if (!target) return;
        if (target.primaryModelId === modelId) return;
        if (target.fallbackModelIds.includes(modelId)) return;
        // 若主模型为空，则设为主；否则加入备份链
        if (!target.primaryModelId) {
            handleUpdate(taskType, { primaryModelId: modelId });
        } else {
            handleUpdate(taskType, {
                fallbackModelIds: [...target.fallbackModelIds, modelId],
            });
        }
    };

    return (
        <Spin spinning={loading}>
            <div style={{ marginBottom: 12, fontSize: 12, color: 'var(--color-text-tertiary, #8e8d89)' }}>
                提示：从下方 Provider 卡片拖拽模型到任务行的主模型或备份区
            </div>
            {(Object.keys(TASK_LABELS) as TaskType[]).map((taskType) => {
                const strategy = strategies.find((s) => s.taskType === taskType);
                if (!strategy) return null;
                const primaryModel = allModels.find((m) => m.id === strategy.primaryModelId);
                return (
                    <div
                        key={taskType}
                        className="mc-route-row"
                        onDragOver={(e) => {
                            e.preventDefault();
                            setDragOverTask(taskType);
                        }}
                        onDragLeave={() => setDragOverTask(null)}
                        onDrop={(e) => handleDrop(e, taskType)}
                    >
                        <div className="mc-route-row__task">{TASK_LABELS[taskType]}</div>
                        <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                                <Select
                                    size="small"
                                    style={{ minWidth: 200 }}
                                    placeholder="选择主模型"
                                    value={strategy.primaryModelId || undefined}
                                    onChange={(v) => handleUpdate(taskType, { primaryModelId: v })}
                                    options={modelOptions}
                                    showSearch
                                    optionFilterProp="label"
                                />
                                {primaryModel && (
                                    <Tag color="blue" style={{ marginRight: 0 }}>
                                        主：{primaryModel.providerName}/{primaryModel.name}
                                    </Tag>
                                )}
                                <Select
                                    size="small"
                                    style={{ width: 100 }}
                                    value={strategy.priority}
                                    onChange={(v: RouteStrategyEntry['priority']) =>
                                        handleUpdate(taskType, { priority: v })
                                    }
                                    options={PRIORITY_OPTIONS}
                                />
                            </div>
                            <div
                                className={`mc-dropzone${dragOverTask === taskType ? ' mc-dropzone--over' : ''}`}
                                style={{ minHeight: 40, padding: '6px 10px' }}
                            >
                                {strategy.fallbackModelIds.length === 0 ? (
                                    <span className="mc-dropzone__placeholder">
                                        拖拽模型到此处添加备份链
                                    </span>
                                ) : (
                                    strategy.fallbackModelIds.map((mid) => {
                                        const m = allModels.find((x) => x.id === mid);
                                        if (!m) return null;
                                        return (
                                            <Tag
                                                key={mid}
                                                closable
                                                onClose={() =>
                                                    handleUpdate(taskType, {
                                                        fallbackModelIds: strategy.fallbackModelIds.filter(
                                                            (x) => x !== mid,
                                                        ),
                                                    })
                                                }
                                            >
                                                备：{m.providerName}/{m.name}
                                            </Tag>
                                        );
                                    })
                                )}
                            </div>
                        </div>
                    </div>
                );
            })}
            {strategies.length === 0 && (
                <Empty description="暂无路由策略" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            )}
        </Spin>
    );
};

export default RouteStrategy;
