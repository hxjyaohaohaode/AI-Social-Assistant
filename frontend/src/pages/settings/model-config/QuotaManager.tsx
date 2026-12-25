import React, { useEffect, useState } from 'react';
import { App, InputNumber, Select, Tooltip, Spin, Empty } from 'antd';
import {
    listQuotas,
    updateQuota,
    type QuotaInfo,
} from '@/services/model-config';

/**
 * 配额管理
 *
 * 功能：
 * - 每个模型月度配额设置
 * - 当前使用量进度条
 * - 超额策略：停止 / 提醒 / 降级
 * - 配额重置日期配置
 */

const EXCESS_STRATEGY_OPTIONS = [
    { value: 'stop', label: '停止调用' },
    { value: 'warn', label: '仅提醒' },
    { value: 'fallback', label: '降级备份' },
];

const QuotaManager: React.FC<{ modelIds: string[] }> = ({ modelIds }) => {
    const { message } = App.useApp();
    const [quotas, setQuotas] = useState<QuotaInfo[]>([]);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            setLoading(true);
            try {
                const res = await listQuotas();
                if (cancelled) return;
                setQuotas(res.data || []);
            } catch {
                // 后端未对接：用 modelIds 初始化空配额
                if (cancelled) return;
                setQuotas(
                    modelIds.map((id) => ({
                        modelId: id,
                        monthlyQuota: 0,
                        usedThisMonth: 0,
                        resetDay: 1,
                        excessStrategy: 'warn',
                    })),
                );
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [modelIds.join(',')]);

    const handleUpdate = async (modelId: string, patch: Partial<QuotaInfo>) => {
        const next = quotas.map((q) => (q.modelId === modelId ? { ...q, ...patch } : q));
        setQuotas(next);
        try {
            await updateQuota(modelId, patch);
            message.success('配额已更新');
        } catch {
            message.warning('保存失败（后端可能未对接），仅本地生效');
        }
    };

    const getFillClass = (pct: number): string => {
        if (pct >= 90) return 'mc-progress__fill mc-progress__fill--danger';
        if (pct >= 70) return 'mc-progress__fill mc-progress__fill--warn';
        return 'mc-progress__fill';
    };

    return (
        <Spin spinning={loading}>
            {quotas.length === 0 ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无配额配置" />
            ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {quotas.map((q) => {
                        const pct = q.monthlyQuota > 0 ? Math.min(100, (q.usedThisMonth / q.monthlyQuota) * 100) : 0;
                        return (
                            <div
                                key={q.modelId}
                                style={{
                                    padding: 12,
                                    background: 'rgba(26,26,30,0.02)',
                                    borderRadius: 8,
                                }}
                            >
                                <div
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        marginBottom: 8,
                                    }}
                                >
                                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text-primary, #1a1a1e)' }}>
                                        {q.modelId}
                                    </span>
                                    <Tooltip title="重置日（每月第 N 天）">
                                        <span style={{ fontSize: 11, color: 'var(--color-text-tertiary, #8e8d89)' }}>
                                            重置日：{q.resetDay} 号
                                        </span>
                                    </Tooltip>
                                </div>

                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                                    <div className="mc-progress" style={{ flex: 1 }}>
                                        <div className={getFillClass(pct)} style={{ width: `${pct}%` }} />
                                    </div>
                                    <span style={{ fontSize: 12, color: 'var(--color-text-secondary, #6b6a66)', minWidth: 100, textAlign: 'right' }}>
                                        {q.usedThisMonth} / {q.monthlyQuota || '∞'}
                                    </span>
                                </div>

                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                                    <div>
                                        <div style={{ fontSize: 11, color: 'var(--color-text-tertiary, #8e8d89)', marginBottom: 2 }}>
                                            月度配额
                                        </div>
                                        <InputNumber
                                            size="small"
                                            min={0}
                                            value={q.monthlyQuota}
                                            onChange={(v) =>
                                                v !== null && handleUpdate(q.modelId, { monthlyQuota: v })
                                            }
                                            style={{ width: '100%' }}
                                        />
                                    </div>
                                    <div>
                                        <div style={{ fontSize: 11, color: 'var(--color-text-tertiary, #8e8d89)', marginBottom: 2 }}>
                                            重置日
                                        </div>
                                        <InputNumber
                                            size="small"
                                            min={1}
                                            max={28}
                                            value={q.resetDay}
                                            onChange={(v) => v !== null && handleUpdate(q.modelId, { resetDay: v })}
                                            style={{ width: '100%' }}
                                        />
                                    </div>
                                    <div>
                                        <div style={{ fontSize: 11, color: 'var(--color-text-tertiary, #8e8d89)', marginBottom: 2 }}>
                                            超额策略
                                        </div>
                                        <Select
                                            size="small"
                                            value={q.excessStrategy}
                                            onChange={(v: QuotaInfo['excessStrategy']) =>
                                                handleUpdate(q.modelId, { excessStrategy: v })
                                            }
                                            options={EXCESS_STRATEGY_OPTIONS}
                                            style={{ width: '100%' }}
                                        />
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </Spin>
    );
};

export default QuotaManager;
