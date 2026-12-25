import React, { useEffect, useState, useCallback } from 'react';
import { Table, Select, DatePicker, Tag, Button, Modal, Descriptions, App, Space } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import {
    listCallLogs,
    type CallLog,
    type CallLogQuery,
} from '@/services/model-config';

/**
 * 调用日志
 *
 * 展示：
 * - 表格：时间 / 模型 / 参数 / token 数 / 耗时 / 成本 / 状态 / 错误
 * - 筛选：按模型 / 状态 / 日期
 * - 分页
 * - 点击查看详情
 */

const { RangePicker } = DatePicker;

const STATUS_TAG: Record<CallLog['status'], { color: string; text: string }> = {
    success: { color: 'green', text: '成功' },
    failed: { color: 'red', text: '失败' },
    timeout: { color: 'orange', text: '超时' },
};

const CallLogs: React.FC<{ modelIds: string[] }> = ({ modelIds }) => {
    const { message } = App.useApp();
    const [logs, setLogs] = useState<CallLog[]>([]);
    const [total, setTotal] = useState(0);
    const [loading, setLoading] = useState(false);
    const [query, setQuery] = useState<CallLogQuery>({ page: 1, pageSize: 10 });
    const [detail, setDetail] = useState<CallLog | null>(null);

    const fetchLogs = useCallback(async () => {
        setLoading(true);
        try {
            const res = await listCallLogs(query);
            setLogs(res.data.items || []);
            setTotal(res.data.total || 0);
        } catch {
            setLogs([]);
            setTotal(0);
            message.error('获取调用日志失败，请稍后重试');
        } finally {
            setLoading(false);
        }
    }, [query, message]);

    useEffect(() => {
        fetchLogs();
    }, [fetchLogs]);

    const columns: ColumnsType<CallLog> = [
        {
            title: '时间',
            dataIndex: 'timestamp',
            key: 'timestamp',
            width: 160,
            render: (v: string) => dayjs(v).format('MM-DD HH:mm:ss'),
        },
        { title: '模型', dataIndex: 'model', key: 'model', width: 140 },
        { title: '任务类型', dataIndex: 'taskType', key: 'taskType', width: 90 },
        {
            title: 'Tokens',
            key: 'tokens',
            width: 120,
            render: (_, r) => (
                <span style={{ fontSize: 12, fontVariantNumeric: 'tabular-nums' }}>
                    ↑{r.inputTokens} ↓{r.outputTokens}
                </span>
            ),
        },
        {
            title: '耗时',
            dataIndex: 'durationMs',
            key: 'durationMs',
            width: 90,
            render: (v: number) => `${v}ms`,
        },
        {
            title: '成本',
            dataIndex: 'cost',
            key: 'cost',
            width: 80,
            render: (v: number) => `¥${v.toFixed(3)}`,
        },
        {
            title: '状态',
            dataIndex: 'status',
            key: 'status',
            width: 80,
            render: (v: CallLog['status']) => (
                <Tag color={STATUS_TAG[v].color}>{STATUS_TAG[v].text}</Tag>
            ),
        },
        {
            title: '操作',
            key: 'action',
            width: 80,
            render: (_, r) => (
                <Button size="small" type="link" onClick={() => setDetail(r)}>
                    详情
                </Button>
            ),
        },
    ];

    return (
        <div>
            <Space style={{ marginBottom: 12 }} wrap>
                <Select
                    allowClear
                    placeholder="模型筛选"
                    style={{ width: 160 }}
                    value={query.model}
                    onChange={(v) => setQuery((q) => ({ ...q, model: v, page: 1 }))}
                    options={modelIds.map((id) => ({ label: id, value: id }))}
                />
                <Select
                    allowClear
                    placeholder="状态筛选"
                    style={{ width: 120 }}
                    value={query.status}
                    onChange={(v) => setQuery((q) => ({ ...q, status: v, page: 1 }))}
                    options={[
                        { label: '成功', value: 'success' },
                        { label: '失败', value: 'failed' },
                        { label: '超时', value: 'timeout' },
                    ]}
                />
                <RangePicker
                    onChange={(dates) => {
                        if (dates && dates[0] && dates[1]) {
                            setQuery((q) => ({
                                ...q,
                                startDate: dates[0]!.format('YYYY-MM-DD'),
                                endDate: dates[1]!.format('YYYY-MM-DD'),
                                page: 1,
                            }));
                        } else {
                            setQuery((q) => ({ ...q, startDate: undefined, endDate: undefined, page: 1 }));
                        }
                    }}
                />
            </Space>

            <Table
                size="small"
                columns={columns}
                dataSource={logs}
                rowKey="id"
                loading={loading}
                pagination={{
                    current: query.page,
                    pageSize: query.pageSize,
                    total,
                    showSizeChanger: true,
                    onChange: (page, pageSize) => setQuery((q) => ({ ...q, page, pageSize })),
                }}
                scroll={{ x: 900 }}
            />

            <Modal
                title="调用详情"
                open={!!detail}
                onCancel={() => setDetail(null)}
                footer={null}
                width={560}
            >
                {detail && (
                    <Descriptions column={1} size="small" bordered>
                        <Descriptions.Item label="日志 ID">{detail.id}</Descriptions.Item>
                        <Descriptions.Item label="时间">
                            {dayjs(detail.timestamp).format('YYYY-MM-DD HH:mm:ss')}
                        </Descriptions.Item>
                        <Descriptions.Item label="模型">{detail.model}</Descriptions.Item>
                        <Descriptions.Item label="任务类型">{detail.taskType}</Descriptions.Item>
                        <Descriptions.Item label="输入 Tokens">{detail.inputTokens}</Descriptions.Item>
                        <Descriptions.Item label="输出 Tokens">{detail.outputTokens}</Descriptions.Item>
                        <Descriptions.Item label="耗时">{detail.durationMs} ms</Descriptions.Item>
                        <Descriptions.Item label="成本">¥{detail.cost.toFixed(4)}</Descriptions.Item>
                        <Descriptions.Item label="状态">
                            <Tag color={STATUS_TAG[detail.status].color}>{STATUS_TAG[detail.status].text}</Tag>
                        </Descriptions.Item>
                        {detail.errorMessage && (
                            <Descriptions.Item label="错误信息">
                                <span style={{ color: 'var(--color-error, #e85d5d)', fontFamily: 'ui-monospace, monospace' }}>
                                    {detail.errorMessage}
                                </span>
                            </Descriptions.Item>
                        )}
                    </Descriptions>
                )}
            </Modal>
        </div>
    );
};

export default CallLogs;
