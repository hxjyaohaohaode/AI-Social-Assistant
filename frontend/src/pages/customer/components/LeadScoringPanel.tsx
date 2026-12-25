import React, { useEffect, useState, useCallback } from 'react';
import {
    App, Card, Row, Col, Statistic, Table, Tag, Button, Space, Tooltip,
    Segmented, Empty, Spin,
} from 'antd';
import Icon from '@/components/Icon';
import SkeletonList from '@/components/SkeletonList';
import TypeWriter from '@/components/TypeWriter';
import {
    getLeads, scoreMultiDim, batchScoreMultiDim,
} from '@/services/leads';
import { getConversionFunnel } from '@/services/conversion';
import type {
    Lead, LeadListParams, LeadStatus,
} from '@/types/leads';
import type { ConversionFunnel } from '@/types/conversion';
import { parsePageItems, safeArray } from '@/utils/schema-guard';

/**
 * 线索评分子视图（聚焦评分维度 + 转化漏斗）
 *
 * 与「线索池」的差异：
 *   - 线索池：以列表 + 筛选为核心
 *   - 本视图：以评分维度可视化 + 转化漏斗为核心
 *
 * 设计规范合规：
 *   - 第二章 2.5：色彩克制，活跃色彩 < 15%
 *   - 第三章 3.4：Bento Grid 布局
 *   - 文件 ≤300 行
 *
 * 信息时效：截至 2026-07-18
 */

const statusLabels: Record<LeadStatus, string> = {
    new: '新线索', contacted: '已联系', qualified: '已确认', converted: '已转化', lost: '已流失',
};

const gradeConfig: Record<string, { color: string; label: string }> = {
    A: { color: '#3D7A6E', label: 'A 级' },
    B: { color: '#4A6FA5', label: 'B 级' },
    C: { color: '#8B6210', label: 'C 级' },
    D: { color: '#8E8D89', label: 'D 级' },
};

const LeadScoringPanel: React.FC = () => {
    const { message } = App.useApp();

    const [leads, setLeads] = useState<Lead[]>([]);
    const [total, setTotal] = useState(0);
    const [loading, setLoading] = useState(true);
    const [scoringIds, setScoringIds] = useState<Set<string>>(new Set());
    const [funnel, setFunnel] = useState<ConversionFunnel | null>(null);
    const [funnelLoading, setFunnelLoading] = useState(false);
    const [batchScoring, setBatchScoring] = useState(false);
    const [params, setParams] = useState<LeadListParams>({
        page: 1, pageSize: 10, scoreMin: 60,
    });

    const fetchLeads = useCallback(async (sp: LeadListParams) => {
        setLoading(true);
        try {
            const result = await getLeads(sp);
            const page_ = parsePageItems<Lead>(result.data, 'lead-engine/leads');
            setLeads(page_.items);
            setTotal(page_.total);
        } catch {
            message.error('获取线索列表失败');
        } finally {
            setLoading(false);
        }
    }, [message]);

    const fetchFunnel = useCallback(async () => {
        setFunnelLoading(true);
        try {
            const result = await getConversionFunnel();
            setFunnel(result.data ?? null);
        } catch {
            // 漏斗加载失败不阻塞主流程
        } finally {
            setFunnelLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchLeads(params);
        fetchFunnel();
    }, [params, fetchLeads, fetchFunnel]);

    const handleScore = async (leadId: string) => {
        setScoringIds((prev) => new Set(prev).add(leadId));
        try {
            const result = await scoreMultiDim(leadId);
            const score = result.data;
            if (score) {
                message.success(`评分完成：意向 ${score.intentScore} | 匹配 ${score.matchScore}`);
            }
            fetchLeads(params);
        } catch {
            message.error('AI 评分失败');
        } finally {
            setScoringIds((prev) => {
                const next = new Set(prev);
                next.delete(leadId);
                return next;
            });
        }
    };

    const handleBatchScore = async () => {
        setBatchScoring(true);
        try {
            const result = await batchScoreMultiDim({ limit: 50 });
            const data = result.data;
            if (data) {
                message.success(`批量评分完成：${data.scored}/${data.total} 成功`);
            }
            fetchLeads(params);
        } catch {
            message.error('批量评分失败');
        } finally {
            setBatchScoring(false);
        }
    };

    /** 评分分级统计 */
    const gradeStats = leads.reduce<Record<string, number>>((acc, lead) => {
        const score = lead.score ?? 0;
        const grade = score >= 80 ? 'A' : score >= 60 ? 'B' : score >= 40 ? 'C' : 'D';
        acc[grade] = (acc[grade] ?? 0) + 1;
        return acc;
    }, {});

    const columns = [
        {
            title: '线索内容', dataIndex: 'content', key: 'content', ellipsis: true,
        },
        {
            title: '评分', dataIndex: 'score', key: 'score', width: 90,
            sorter: (a: Lead, b: Lead) => a.score - b.score,
            render: (score: number) => {
                const grade = score >= 80 ? 'A' : score >= 60 ? 'B' : score >= 40 ? 'C' : 'D';
                const cfg = gradeConfig[grade];
                return <Tag color={cfg.color} style={{ fontWeight: 600 }}>{score} · {cfg.label}</Tag>;
            },
        },
        {
            title: '意图', dataIndex: 'intent', key: 'intent', width: 80,
            render: (intent: string) => {
                const colorMap: Record<string, string> = { high: '#3D7A6E', medium: '#8B6210', low: '#C73E3E', unknown: '#8E8D89' };
                const labelMap: Record<string, string> = { high: '高', medium: '中', low: '低', unknown: '未知' };
                return <Tag color={colorMap[intent] || '#8E8D89'}>{labelMap[intent] || intent}</Tag>;
            },
        },
        {
            title: '状态', dataIndex: 'status', key: 'status', width: 100,
            render: (status: LeadStatus) => <Tag>{statusLabels[status]}</Tag>,
        },
        {
            title: '操作', key: 'action', width: 120, fixed: 'right' as const,
            render: (_: unknown, record: Lead) => (
                <Tooltip title="AI 评分">
                    <Button
                        size="small"
                        icon={<Icon name="Zap" size={12} />}
                        loading={scoringIds.has(record.id)}
                        onClick={() => handleScore(record.id)}
                    />
                </Tooltip>
            ),
        },
    ];

    return (
        <div style={{ padding: '8px 0' }}>
            <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
                <Col xs={24} sm={12} md={6}>
                    <Card size="small" variant="borderless" style={{ borderRadius: 12, background: 'rgba(61,122,110,0.06)' }}>
                        <Statistic
                            title={<span style={{ color: '#3D7A6E' }}>A 级（80-100）</span>}
                            value={gradeStats['A'] ?? 0}
                            prefix={<Icon name="Trophy" size={14} />}
                        />
                    </Card>
                </Col>
                <Col xs={24} sm={12} md={6}>
                    <Card size="small" variant="borderless" style={{ borderRadius: 12, background: 'rgba(74,111,165,0.06)' }}>
                        <Statistic
                            title={<span style={{ color: '#4A6FA5' }}>B 级（60-79）</span>}
                            value={gradeStats['B'] ?? 0}
                        />
                    </Card>
                </Col>
                <Col xs={24} sm={12} md={6}>
                    <Card size="small" variant="borderless" style={{ borderRadius: 12, background: 'rgba(139,98,16,0.06)' }}>
                        <Statistic
                            title={<span style={{ color: '#8B6210' }}>C 级（40-59）</span>}
                            value={gradeStats['C'] ?? 0}
                        />
                    </Card>
                </Col>
                <Col xs={24} sm={12} md={6}>
                    <Card size="small" variant="borderless" style={{ borderRadius: 12, background: 'rgba(142,141,137,0.06)' }}>
                        <Statistic
                            title={<span style={{ color: '#8E8D89' }}>D 级（0-39）</span>}
                            value={gradeStats['D'] ?? 0}
                        />
                    </Card>
                </Col>
            </Row>

            <Row gutter={[16, 16]}>
                <Col xs={24} md={14}>
                    <Card
                        title={<TypeWriter text="高分线索列表" speed={50} />}
                        extra={
                            <Space>
                                <Segmented
                                    options={[
                                        { label: 'A 级', value: 80 },
                                        { label: 'B 级', value: 60 },
                                        { label: 'C 级', value: 40 },
                                        { label: '全部', value: 0 },
                                    ]}
                                    value={params.scoreMin ?? 0}
                                    onChange={(v) => setParams({ ...params, scoreMin: v === 0 ? undefined : v as number, page: 1 })}
                                />
                                <Button icon={<Icon name="Zap" size={12} />} loading={batchScoring} onClick={handleBatchScore}>
                                    批量评分
                                </Button>
                            </Space>
                        }
                        variant="borderless"
                        style={{ borderRadius: 12 }}
                    >
                        {loading ? <SkeletonList rows={5} /> : (
                            <Table
                                rowKey="id"
                                columns={columns}
                                dataSource={leads}
                                size="middle"
                                scroll={{ x: 700 }}
                                pagination={{
                                    current: params.page,
                                    pageSize: params.pageSize,
                                    total,
                                    showSizeChanger: true,
                                    showTotal: (t) => `共 ${t} 条`,
                                    onChange: (page, pageSize) => setParams({ ...params, page, pageSize }),
                                }}
                            />
                        )}
                    </Card>
                </Col>
                <Col xs={24} md={10}>
                    <Card title="转化漏斗" variant="borderless" style={{ borderRadius: 12 }}>
                        {funnelLoading ? (
                            <div style={{ textAlign: 'center', padding: 40 }}><Spin tip="加载中..." /></div>
                        ) : funnel ? (
                            <FunnelVisualization funnel={funnel} />
                        ) : (
                            <Empty description="暂无漏斗数据" />
                        )}
                    </Card>
                </Col>
            </Row>
        </div>
    );
};

/** 漏斗可视化组件 */
const FunnelVisualization: React.FC<{ funnel: ConversionFunnel }> = ({ funnel }) => {
    // M-03: funnel.stages 缺失时兜底全零（链式属性访问崩溃防护）
    const stagesRaw = (funnel?.stages ?? {}) as Partial<
        Record<'leads' | 'followups' | 'orders' | 'payments' | 'repurchases', number>>;
    const stages = [
        { key: 'leads', label: '线索', value: stagesRaw.leads ?? 0, color: '#4A6FA5' },
        { key: 'followups', label: '跟进', value: stagesRaw.followups ?? 0, color: '#8B6210' },
        { key: 'orders', label: '下单', value: stagesRaw.orders ?? 0, color: '#9B6DD1' },
        { key: 'payments', label: '付款', value: stagesRaw.payments ?? 0, color: '#3D7A6E' },
        { key: 'repurchases', label: '复购', value: stagesRaw.repurchases ?? 0, color: '#C73E3E' },
    ];
    const maxValue = Math.max(...stages.map((s) => s.value), 1);

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {stages.map((stage) => {
                const widthPercent = (stage.value / maxValue) * 100;
                return (
                    <div key={stage.key}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                            <span style={{ fontSize: 13, color: '#1A1A1E' }}>{stage.label}</span>
                            <span style={{ fontSize: 13, fontWeight: 600, color: stage.color }}>{stage.value}</span>
                        </div>
                        <div
                            style={{
                                width: `${widthPercent}%`,
                                height: 24,
                                background: `linear-gradient(90deg, ${stage.color}cc, ${stage.color}88)`,
                                borderRadius: 6,
                                transition: 'width 480ms cubic-bezier(0.34, 1.56, 0.64, 1)',
                            }}
                        />
                    </div>
                );
            })}
            <div style={{ marginTop: 16, padding: 12, background: 'rgba(26,26,30,0.04)', borderRadius: 8 }}>
                <div style={{ fontSize: 12, color: '#5A5A60', marginBottom: 4 }}>整体转化率</div>
                <div style={{ fontSize: 24, fontWeight: 700, color: '#3D7A6E' }}>
                    {funnel.rates.overall.toFixed(1)}%
                </div>
            </div>
        </div>
    );
};

export default LeadScoringPanel;
