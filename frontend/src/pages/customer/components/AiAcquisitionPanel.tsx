import React, { useEffect, useState, useCallback } from 'react';
import {
    App, Card, Row, Col, Form, Select, Input, Button, Statistic,
    Table, Tag, Space, Tooltip, Popconfirm, Empty,
} from 'antd';
import Icon from '@/components/Icon';
import TypeWriter from '@/components/TypeWriter';
import SkeletonList from '@/components/SkeletonList';
import { getLeads, collectLeads, autoAssignLead, getLeadStatistics } from '@/services/leads';
import { parsePageItems, safeArray } from '@/utils/schema-guard';
import type {
    Lead, LeadPlatform, LeadSourceType, LeadCollectInteraction, LeadStatistics,
} from '@/types/leads';

const { TextArea } = Input;

/**
 * AI 获客子视图（多平台线索采集 + 自动分配）
 *
 * 与「线索池」差异：本视图以采集表单 + 快速分配为核心，侧重"做"而非"看"。
 * 后端 API：POST /leads/collect, POST /leads/:id/auto-assign, GET /leads, GET /leads/statistics
 * 设计规范：浅色基底 + Bento Grid + Spring 动效。文件 ≤300 行。
 * 信息时效：截至 2026-07-18
 */

const platformLabels: Record<LeadPlatform, string> = {
    douyin: '抖音', xiaohongshu: '小红书', wechat_channel: '视频号', other: '其他',
};
const sourceTypeLabels: Record<LeadSourceType, string> = {
    comment: '评论', direct_message: '私信', follow: '关注', form: '表单', profile: '主页',
};

const AiAcquisitionPanel: React.FC = () => {
    const { message } = App.useApp();
    const [stats, setStats] = useState<LeadStatistics | null>(null);
    const [pendingLeads, setPendingLeads] = useState<Lead[]>([]);
    const [listLoading, setListLoading] = useState(false);
    const [assigningIds, setAssigningIds] = useState<Set<string>>(new Set());
    const [batchAssigning, setBatchAssigning] = useState(false);
    const [collecting, setCollecting] = useState(false);
    const [form] = Form.useForm<{
        platform: LeadPlatform; sourceType: LeadSourceType;
        platformUserId: string; content: string; phone: string; wechat: string;
    }>();

    /** 加载统计 + 待分配线索（status=new） */
    const loadData = useCallback(async () => {
        setListLoading(true);
        try {
            const [statsRes, listRes] = await Promise.all([
                getLeadStatistics(30).catch(() => null),
                getLeads({ page: 1, pageSize: 20, status: 'new' }).catch(() => null),
            ]);
            if (statsRes?.data) setStats(statsRes.data);
            if (listRes?.data) setPendingLeads(parsePageItems<Lead>(listRes.data, 'lead-engine/leads').items);
        } finally {
            setListLoading(false);
        }
    }, []);

    useEffect(() => { loadData(); }, [loadData]);

    /** 提交采集表单：构造 LeadCollectInteraction 调用后端 collectLeads */
    const handleCollect = async () => {
        try {
            const values = await form.validateFields();
            setCollecting(true);
            const contactInfo: Record<string, string> = {};
            if (values.phone?.trim()) contactInfo.phone = values.phone.trim();
            if (values.wechat?.trim()) contactInfo.wechat = values.wechat.trim();
            const interaction: LeadCollectInteraction = {
                platformUserId: values.platformUserId.trim() || `manual_${Date.now()}`,
                sourceType: values.sourceType,
                content: values.content.trim(),
                ...(Object.keys(contactInfo).length > 0 ? { contactInfo } : {}),
            };
            const result = await collectLeads(values.platform, [interaction]);
            const data = result.data;
            if (data) {
                if (data.collected > 0) {
                    message.success(`采集成功：新增 ${data.collected} 条，跳过 ${data.skipped} 条（去重）`);
                    form.resetFields(['platformUserId', 'content', 'phone', 'wechat']);
                    loadData();
                } else {
                    message.warning(`未新增线索（${data.skipped} 条因重复被跳过）`);
                }
            }
        } catch (err) {
            // validateFields 失败时不报错（表单自身已展示错误）
            if ((err as { errorFields?: unknown })?.errorFields) return;
            message.error('采集失败，请稍后重试');
        } finally {
            setCollecting(false);
        }
    };

    /** 单条自动分配 */
    const handleAutoAssign = async (leadId: string) => {
        setAssigningIds((prev) => new Set(prev).add(leadId));
        try {
            const result = await autoAssignLead(leadId);
            const data = result.data;
            if (data) {
                message.success(`已分配给 ${data.assignedTo}：${data.reason}`);
                setPendingLeads((prev) => prev.filter((l) => l.id !== leadId));
            }
        } catch {
            message.error('自动分配失败');
        } finally {
            setAssigningIds((prev) => {
                const next = new Set(prev);
                next.delete(leadId);
                return next;
            });
        }
    };

    /** 批量自动分配（顺序执行，避免后端并发冲突） */
    const handleBatchAssign = async () => {
        if (pendingLeads.length === 0) { message.info('暂无待分配线索'); return; }
        setBatchAssigning(true);
        let success = 0; let failed = 0;
        for (const lead of pendingLeads) {
            try { await autoAssignLead(lead.id); success += 1; }
            catch { failed += 1; }
        }
        setBatchAssigning(false);
        if (success > 0) {
            message.success(`批量分配完成：成功 ${success} 条${failed > 0 ? `，失败 ${failed} 条` : ''}`);
        } else {
            message.error('批量分配全部失败');
        }
        loadData();
    };

    // M-03: byStatus 前置数组守卫（同 LeadStatsCards）
    const byStatus = safeArray<LeadStatistics['byStatus'][number]>(stats?.byStatus);
    const newCount = byStatus.find((s) => s.status === 'new')?.count ?? 0;
    const contactedCount = byStatus.find((s) => s.status === 'contacted')?.count ?? 0;
    const convertedCount = byStatus.find((s) => s.status === 'converted')?.count ?? 0;

    const columns = [
        {
            title: '线索内容', dataIndex: 'content', key: 'content', ellipsis: true,
            render: (text: string, record: Lead) => (
                <Space size={4} direction="vertical" style={{ width: '100%' }}>
                    <span style={{ fontSize: 13 }}>{text}</span>
                    <Space size={4} wrap>
                        <Tag color="blue" style={{ fontSize: 11 }}>{platformLabels[record.platform] || record.platform}</Tag>
                        {record.sourceType && (
                            <Tag style={{ fontSize: 11 }}>{sourceTypeLabels[record.sourceType] || record.sourceType}</Tag>
                        )}
                    </Space>
                </Space>
            ),
        },
        {
            title: '评分', dataIndex: 'score', key: 'score', width: 70,
            render: (score: number) => (
                <Tag color={score >= 70 ? '#3D7A6E' : score >= 40 ? '#8B6210' : '#8E8D89'}>{score}</Tag>
            ),
        },
        {
            title: '操作', key: 'action', width: 90, fixed: 'right' as const,
            render: (_: unknown, record: Lead) => (
                <Popconfirm
                    title="自动分配"
                    description="按区域 + 负载均衡自动分配给最合适的销售？"
                    onConfirm={() => handleAutoAssign(record.id)}
                    okText="确认" cancelText="取消"
                >
                    <Tooltip title="自动分配">
                        <Button size="small" icon={<Icon name="Users" size={12} />} loading={assigningIds.has(record.id)} />
                    </Tooltip>
                </Popconfirm>
            ),
        },
    ];

    return (
        <div style={{ padding: '8px 0' }}>
            {/* 统计卡片：Bento Grid 4 列非对称 */}
            <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
                <Col xs={12} md={6}>
                    <Card size="small" variant="borderless" style={{ borderRadius: 12, background: 'rgba(74,111,165,0.06)' }}>
                        <Statistic title={<span style={{ color: '#4A6FA5' }}>今日新增</span>}
                            value={stats?.total ?? 0} prefix={<Icon name="Plus" size={14} />} />
                    </Card>
                </Col>
                <Col xs={12} md={6}>
                    <Card size="small" variant="borderless" style={{ borderRadius: 12, background: 'rgba(142,141,137,0.06)' }}>
                        <Statistic title={<span style={{ color: '#8E8D89' }}>待分配</span>}
                            value={newCount} prefix={<Icon name="Inbox" size={14} />} />
                    </Card>
                </Col>
                <Col xs={12} md={6}>
                    <Card size="small" variant="borderless" style={{ borderRadius: 12, background: 'rgba(139,98,16,0.06)' }}>
                        <Statistic title={<span style={{ color: '#8B6210' }}>已联系</span>}
                            value={contactedCount} prefix={<Icon name="MessageSquare" size={14} />} />
                    </Card>
                </Col>
                <Col xs={12} md={6}>
                    <Card size="small" variant="borderless" style={{ borderRadius: 12, background: 'rgba(61,122,110,0.06)' }}>
                        <Statistic title={<span style={{ color: '#3D7A6E' }}>已转化</span>}
                            value={convertedCount} prefix={<Icon name="Trophy" size={14} />} />
                    </Card>
                </Col>
            </Row>

            <Row gutter={[16, 16]}>
                {/* 左栏：采集表单 */}
                <Col xs={24} md={10}>
                    <Card title={<TypeWriter text="线索采集" speed={50} />} variant="borderless" style={{ borderRadius: 12 }}>
                        <Form form={form} layout="vertical" initialValues={{ platform: 'douyin', sourceType: 'comment' }}>
                            <Row gutter={12}>
                                <Col span={12}>
                                    <Form.Item name="platform" label="平台" rules={[{ required: true, message: '请选择平台' }]}>
                                        <Select options={Object.entries(platformLabels).map(([value, label]) => ({ value, label }))} />
                                    </Form.Item>
                                </Col>
                                <Col span={12}>
                                    <Form.Item name="sourceType" label="来源类型" rules={[{ required: true, message: '请选择来源' }]}>
                                        <Select options={Object.entries(sourceTypeLabels).map(([value, label]) => ({ value, label }))} />
                                    </Form.Item>
                                </Col>
                            </Row>
                            <Form.Item name="platformUserId" label="平台用户 ID">
                                <Input placeholder="可选，留空自动生成" maxLength={64} />
                            </Form.Item>
                            <Form.Item name="content" label="线索内容" rules={[{ required: true, message: '请输入线索内容' }]}>
                                <TextArea rows={3} placeholder="用户评论/私信/表单提交内容" maxLength={500} showCount />
                            </Form.Item>
                            <Row gutter={12}>
                                <Col span={12}>
                                    <Form.Item name="phone" label="手机号"><Input placeholder="可选" maxLength={20} /></Form.Item>
                                </Col>
                                <Col span={12}>
                                    <Form.Item name="wechat" label="微信号"><Input placeholder="可选" maxLength={30} /></Form.Item>
                                </Col>
                            </Row>
                            <Button type="primary" block icon={<Icon name="Send" size={14} />}
                                loading={collecting} onClick={handleCollect}>
                                采集入库
                            </Button>
                        </Form>
                    </Card>
                </Col>

                {/* 右栏：待分配线索列表 */}
                <Col xs={24} md={14}>
                    <Card
                        title={
                            <Space>
                                <Icon name="Inbox" size={14} />
                                <span>待分配线索</span>
                                <Tag style={{ marginLeft: 8 }}>{pendingLeads.length}</Tag>
                            </Space>
                        }
                        extra={
                            <Button size="small" icon={<Icon name="Users" size={12} />}
                                loading={batchAssigning} onClick={handleBatchAssign}
                                disabled={pendingLeads.length === 0}>
                                批量分配
                            </Button>
                        }
                        variant="borderless" style={{ borderRadius: 12 }}
                    >
                        {listLoading ? (
                            <SkeletonList rows={5} />
                        ) : pendingLeads.length === 0 ? (
                            <Empty description="暂无待分配线索" style={{ marginTop: 40 }}>
                                <Button onClick={loadData} icon={<Icon name="Refresh" size={12} />}>刷新</Button>
                            </Empty>
                        ) : (
                            <Table rowKey="id" columns={columns} dataSource={pendingLeads} size="middle"
                                scroll={{ x: 500 }}
                                pagination={{ pageSize: 5, showSizeChanger: false, size: 'small' }}
                            />
                        )}
                    </Card>
                </Col>
            </Row>
        </div>
    );
};

export default AiAcquisitionPanel;
