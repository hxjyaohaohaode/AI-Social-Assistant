import React, { useEffect, useState } from 'react';
import { App, InputNumber, Select, Table, Tag, Empty, Spin } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
    getFailoverConfig,
    updateFailoverConfig,
    type FailoverConfig,
} from '@/services/model-config';

/**
 * 故障切换配置
 *
 * 功能：
 * - 主模型 + 备份模型链（拖拽排序）
 * - 触发条件：超时 / 限流 / 错误率
 * - 切换日志（最近 10 次）
 */

interface FailoverConfigProps {
    modelId: string;
    /** 可选的备份模型 id 列表 */
    availableModelIds: string[];
}

const FailoverConfigPanel: React.FC<FailoverConfigProps> = ({
    modelId,
    availableModelIds,
}) => {
    const { message } = App.useApp();
    const [config, setConfig] = useState<FailoverConfig | null>(null);
    const [loading, setLoading] = useState(false);
    const [dragIndex, setDragIndex] = useState<number | null>(null);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            setLoading(true);
            try {
                const res = await getFailoverConfig(modelId);
                if (!cancelled) setConfig(res.data);
            } catch {
                // 后端未对接：初始化空配置
                if (!cancelled) {
                    setConfig({
                        modelId,
                        failoverChain: [],
                        triggers: { timeoutMs: 30000, rateLimitThreshold: 80, errorRateThreshold: 20 },
                        switchLogs: [],
                    });
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [modelId]);

    const handleUpdate = async (patch: Partial<FailoverConfig>) => {
        if (!config) return;
        const next = { ...config, ...patch };
        setConfig(next);
        try {
            await updateFailoverConfig(modelId, patch);
            message.success('故障切换配置已保存');
        } catch {
            message.warning('保存失败（后端可能未对接），仅本地生效');
        }
    };

    const handleTriggersChange = (key: keyof FailoverConfig['triggers'], value: number) => {
        if (!config) return;
        handleUpdate({ triggers: { ...config.triggers, [key]: value } });
    };

    /** 拖拽排序备份链 */
    const handleDragStart = (index: number) => setDragIndex(index);
    const handleDragOver = (e: React.DragEvent) => e.preventDefault();
    const handleDrop = (index: number) => {
        if (dragIndex === null || !config || dragIndex === index) return;
        const next = [...config.failoverChain];
        const [moved] = next.splice(dragIndex, 1);
        next.splice(index, 0, moved);
        setDragIndex(null);
        handleUpdate({ failoverChain: next });
    };

    const logColumns: ColumnsType<FailoverConfig['switchLogs'][number]> = [
        { title: '时间', dataIndex: 'timestamp', key: 'timestamp', width: 160 },
        {
            title: '切换',
            key: 'switch',
            render: (_, r) => (
                <span>
                    <Tag color="red">{r.fromModel}</Tag>
                    <span style={{ margin: '0 4px' }}>→</span>
                    <Tag color="green">{r.toModel}</Tag>
                </span>
            ),
        },
        { title: '原因', dataIndex: 'reason', key: 'reason' },
    ];

    return (
        <Spin spinning={loading}>
            {config && (
                <>
                    <div style={{ marginBottom: 16 }}>
                        <h4 style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>备份模型链（拖拽排序）</h4>
                        <div
                            className="mc-dropzone"
                            style={{ minHeight: 60 }}
                            onDragOver={handleDragOver}
                        >
                            {config.failoverChain.length === 0 ? (
                                <span className="mc-dropzone__placeholder">
                                    从下方选择备份模型添加到链中
                                </span>
                            ) : (
                                config.failoverChain.map((mid, idx) => (
                                    <Tag
                                        key={mid}
                                        color="blue"
                                        draggable
                                        onDragStart={() => handleDragStart(idx)}
                                        onDragOver={handleDragOver}
                                        onDrop={() => handleDrop(idx)}
                                        closable
                                        onClose={() =>
                                            handleUpdate({
                                                failoverChain: config.failoverChain.filter((_, i) => i !== idx),
                                            })
                                        }
                                        style={{ cursor: 'move', userSelect: 'none' }}
                                    >
                                        {idx + 1}. {mid}
                                    </Tag>
                                ))
                            )}
                        </div>
                        <Select
                            mode="multiple"
                            placeholder="选择备份模型"
                            style={{ width: '100%', marginTop: 8 }}
                            value={config.failoverChain}
                            onChange={(v) => handleUpdate({ failoverChain: v })}
                            options={availableModelIds.map((id) => ({ label: id, value: id }))}
                        />
                    </div>

                    <h4 style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>触发条件</h4>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, marginBottom: 16 }}>
                        <div>
                            <div style={{ fontSize: 12, color: 'var(--color-text-secondary, #6b6a66)', marginBottom: 4 }}>
                                超时阈值（ms）
                            </div>
                            <InputNumber
                                min={1000}
                                max={120000}
                                step={1000}
                                value={config.triggers.timeoutMs}
                                onChange={(v) => v !== null && handleTriggersChange('timeoutMs', v)}
                                style={{ width: '100%' }}
                            />
                        </div>
                        <div>
                            <div style={{ fontSize: 12, color: 'var(--color-text-secondary, #6b6a66)', marginBottom: 4 }}>
                                限流阈值（%）
                            </div>
                            <InputNumber
                                min={1}
                                max={100}
                                value={config.triggers.rateLimitThreshold}
                                onChange={(v) => v !== null && handleTriggersChange('rateLimitThreshold', v)}
                                style={{ width: '100%' }}
                            />
                        </div>
                        <div>
                            <div style={{ fontSize: 12, color: 'var(--color-text-secondary, #6b6a66)', marginBottom: 4 }}>
                                错误率阈值（%）
                            </div>
                            <InputNumber
                                min={1}
                                max={100}
                                value={config.triggers.errorRateThreshold}
                                onChange={(v) => v !== null && handleTriggersChange('errorRateThreshold', v)}
                                style={{ width: '100%' }}
                            />
                        </div>
                    </div>

                    <h4 style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>切换日志（最近 10 次）</h4>
                    {config.switchLogs.length === 0 ? (
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无切换记录" />
                    ) : (
                        <Table
                            size="small"
                            columns={logColumns}
                            dataSource={config.switchLogs.slice(0, 10)}
                            rowKey={(r) => `${r.timestamp}-${r.fromModel}`}
                            pagination={false}
                        />
                    )}
                </>
            )}
        </Spin>
    );
};

export default FailoverConfigPanel;
