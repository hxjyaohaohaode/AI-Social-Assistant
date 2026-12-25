import React, { useEffect, useState, useMemo } from 'react';
import AutoChart from '@/components/charts/AutoChart';
import { Segmented, Spin, List, Empty, App } from 'antd';
import { getCostStats, type CostStat } from '@/services/model-config';

/**
 * 成本看板
 *
 * 展示：
 * - 今日 / 本周 / 本月总成本（统计数字）
 * - 按模型分组成本（饼图）
 * - 按任务类型分组成本（柱状图）
 * - 按用户分组成本（列表）
 * - 按日期趋势（折线图）
 *
 * 使用 ECharts（已在项目中）
 */

type Range = 'today' | 'week' | 'month';

const CostDashboard: React.FC = () => {
    const { message } = App.useApp();
    const [range, setRange] = useState<Range>('month');
    const [stat, setStat] = useState<CostStat | null>(null);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            setLoading(true);
            try {
                const res = await getCostStats(range);
                if (!cancelled && res.data) setStat(res.data);
            } catch {
                if (!cancelled) {
                    setStat(null);
                    message.error('获取成本看板数据失败');
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [range, message]);

    const pieOption = useMemo(
        () => ({
            tooltip: { trigger: 'item', formatter: '{b}: ¥{c} ({d}%)' },
            legend: { bottom: 0, textStyle: { color: '#6B6A66', fontSize: 11 } },
            series: [
                {
                    type: 'pie',
                    radius: ['45%', '70%'],
                    avoidLabelOverlap: false,
                    itemStyle: { borderRadius: 6, borderColor: '#FAF9F7', borderWidth: 2 },
                    label: { show: false },
                    emphasis: { label: { show: true, fontSize: 14, fontWeight: 'bold' } },
                    data: (stat?.byModel || []).map((x) => ({ name: x.model, value: x.cost })),
                    color: ['#4A6FA5', '#6FAF9B', '#D4A574', '#5B7DB1', '#E85D5D'],
                },
            ],
        }),
        [stat],
    );

    const barOption = useMemo(
        () => ({
            tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
            grid: { left: 40, right: 20, top: 20, bottom: 30 },
            xAxis: {
                type: 'category',
                data: (stat?.byTaskType || []).map((x) => x.taskType),
                axisLabel: { color: '#6B6A66', fontSize: 11 },
            },
            yAxis: {
                type: 'value',
                axisLabel: { color: '#6B6A66', fontSize: 11, formatter: '¥{value}' },
                splitLine: { lineStyle: { color: 'rgba(26,26,30,0.06)' } },
            },
            series: [
                {
                    type: 'bar',
                    data: (stat?.byTaskType || []).map((x) => x.cost),
                    barWidth: '50%',
                    itemStyle: {
                        borderRadius: [4, 4, 0, 0],
                        color: '#4A6FA5',
                    },
                },
            ],
        }),
        [stat],
    );

    const lineOption = useMemo(
        () => ({
            tooltip: { trigger: 'axis' },
            grid: { left: 40, right: 20, top: 20, bottom: 30 },
            xAxis: {
                type: 'category',
                data: (stat?.byDate || []).map((x) => x.date),
                axisLabel: { color: '#6B6A66', fontSize: 10, rotate: 30 },
            },
            yAxis: {
                type: 'value',
                axisLabel: { color: '#6B6A66', fontSize: 11, formatter: '¥{value}' },
                splitLine: { lineStyle: { color: 'rgba(26,26,30,0.06)' } },
            },
            series: [
                {
                    type: 'line',
                    data: (stat?.byDate || []).map((x) => x.cost),
                    smooth: true,
                    symbol: 'circle',
                    symbolSize: 6,
                    lineStyle: { width: 2, color: '#4A6FA5' },
                    itemStyle: { color: '#4A6FA5' },
                    areaStyle: {
                        color: {
                            type: 'linear',
                            x: 0,
                            y: 0,
                            x2: 0,
                            y2: 1,
                            colorStops: [
                                { offset: 0, color: 'rgba(74,111,165,0.25)' },
                                { offset: 1, color: 'rgba(74,111,165,0.02)' },
                            ],
                        },
                    },
                },
            ],
        }),
        [stat],
    );

    return (
        <Spin spinning={loading}>
            <Segmented
                size="small"
                value={range}
                onChange={(v) => setRange(v as Range)}
                options={[
                    { label: '今日', value: 'today' },
                    { label: '本周', value: 'week' },
                    { label: '本月', value: 'month' },
                ]}
                style={{ marginBottom: 12 }}
            />
            {!stat && !loading ? (
                <Empty description="暂无成本数据" />
            ) : (
                <>
                    <div className="mc-stat-grid" style={{ marginBottom: 16 }}>
                        <div className="mc-stat">
                            <div className="mc-stat__value">¥{(stat?.today ?? 0).toFixed(1)}</div>
                            <div className="mc-stat__label">今日</div>
                        </div>
                        <div className="mc-stat">
                            <div className="mc-stat__value">¥{(stat?.thisWeek ?? 0).toFixed(1)}</div>
                            <div className="mc-stat__label">本周</div>
                        </div>
                        <div className="mc-stat">
                            <div className="mc-stat__value">¥{(stat?.thisMonth ?? 0).toFixed(1)}</div>
                            <div className="mc-stat__label">本月</div>
                        </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
                        <div>
                            <div style={{ fontSize: 12, color: 'var(--color-text-secondary, #6b6a66)', marginBottom: 4 }}>
                                按模型
                            </div>
                            <AutoChart option={pieOption} style={{ height: 180 }} />
                        </div>
                        <div>
                            <div style={{ fontSize: 12, color: 'var(--color-text-secondary, #6b6a66)', marginBottom: 4 }}>
                                按任务类型
                            </div>
                            <AutoChart option={barOption} style={{ height: 180 }} />
                        </div>
                    </div>

                    <div style={{ marginBottom: 12 }}>
                        <div style={{ fontSize: 12, color: 'var(--color-text-secondary, #6b6a66)', marginBottom: 4 }}>
                            日期趋势
                        </div>
                        <AutoChart option={lineOption} style={{ height: 160 }} />
                    </div>

                    <div>
                        <div style={{ fontSize: 12, color: 'var(--color-text-secondary, #6b6a66)', marginBottom: 4 }}>
                            按用户
                        </div>
                        <List
                            size="small"
                            dataSource={stat?.byUser || []}
                            renderItem={(item, idx) => (
                                <List.Item style={{ padding: '6px 0', borderBottom: '1px solid rgba(26,26,30,0.04)' }}>
                                    <span style={{ fontSize: 13 }}>
                                        {idx + 1}. {item.userName}
                                    </span>
                                    <span style={{ fontWeight: 600, color: 'var(--color-text-primary, #1a1a1e)' }}>
                                        ¥{item.cost.toFixed(2)}
                                    </span>
                                </List.Item>
                            )}
                        />
                    </div>
                </>
            )}
        </Spin>
    );
};

export default CostDashboard;
