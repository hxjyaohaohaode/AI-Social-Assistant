/**
 * Tab 3: 事件日志 — 全量事件流查询（类型/严重级别/平台/时间范围过滤）。
 */
import React, { useCallback, useEffect, useState } from 'react';
import { App, Button, DatePicker, Input, Select, Space, Table, Tag, Tooltip, Typography } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import { cookieEventApi, type CookieEvent, type CookiePlatform, type EventSeverity } from '@/services/cookie-bridge';
import type { ApiResponse } from '@/types/api';
import { safeDateText } from '@/utils/schema-guard';
import type { ColumnsType } from 'antd/es/table';
import { EVENT_SEVERITY_COLOR, EVENT_SEVERITY_LABEL, PLATFORM_COLOR, PLATFORM_LABEL } from './constants';
import type { EventFilters } from './types';

const { RangePicker } = DatePicker;
const { Text } = Typography;

const EventsTab: React.FC = () => {
  const { message } = App.useApp();
  const [data, setData] = useState<CookieEvent[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [filters, setFilters] = useState<EventFilters>({});

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await cookieEventApi.listEvents({ page, pageSize, ...filters });
      const payload = (res as ApiResponse<{ items: CookieEvent[]; total: number }>).data;
      setData(payload.items);
      setTotal(payload.total);
    } catch (err) {
      message.error('查询事件日志失败');
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, filters, message]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const columns: ColumnsType<CookieEvent> = [
    {
      title: '严重级别',
      dataIndex: 'severity',
      width: 100,
      render: (v: EventSeverity) => (
        <Tag color={EVENT_SEVERITY_COLOR[v]}>{EVENT_SEVERITY_LABEL[v]}</Tag>
      ),
    },
    {
      title: '事件类型',
      dataIndex: 'eventType',
      width: 180,
      render: (v: string) => <Text code style={{ fontSize: 12 }}>{v}</Text>,
    },
    {
      title: '平台',
      dataIndex: 'platform',
      width: 90,
      render: (v: CookiePlatform) => (
        <Tag color={PLATFORM_COLOR[v]}>{PLATFORM_LABEL[v]}</Tag>
      ),
    },
    {
      title: '账号',
      dataIndex: 'accountName',
      width: 140,
      render: (v: string | null) => v || <Text type="secondary">-</Text>,
    },
    {
      title: '标题',
      dataIndex: 'title',
      ellipsis: true,
      render: (v: string) => <Text strong>{v}</Text>,
    },
    {
      title: '详情',
      dataIndex: 'detail',
      ellipsis: true,
      render: (v: string) => <Text type="secondary">{v}</Text>,
    },
    {
      title: '发生时间',
      dataIndex: 'occurredAt',
      width: 160,
      render: (v: string) => safeDateText(v),
    },
    {
      title: '任务 ID',
      dataIndex: 'taskId',
      width: 120,
      render: (v: string | null) =>
        v ? (
          <Tooltip title={v}>
            <Text code style={{ fontSize: 11 }}>{v.substring(0, 8)}...</Text>
          </Tooltip>
        ) : (
          <Text type="secondary">-</Text>
        ),
    },
  ];

  return (
    <div>
      <Space style={{ marginBottom: 16 }} wrap>
        <Select
          placeholder="严重级别"
          allowClear
          value={filters.severity}
          onChange={(v) => {
            setFilters({ ...filters, severity: v });
            setPage(1);
          }}
          style={{ minWidth: 120 }}
          options={(Object.keys(EVENT_SEVERITY_LABEL) as EventSeverity[]).map((s) => ({
            label: EVENT_SEVERITY_LABEL[s],
            value: s,
          }))}
        />
        <Select
          placeholder="平台"
          allowClear
          value={filters.platform}
          onChange={(v) => {
            setFilters({ ...filters, platform: v });
            setPage(1);
          }}
          style={{ minWidth: 120 }}
          options={(Object.keys(PLATFORM_LABEL) as CookiePlatform[]).map((p) => ({
            label: PLATFORM_LABEL[p],
            value: p,
          }))}
        />
        <Input
          placeholder="账号名"
          allowClear
          value={filters.accountName}
          onChange={(e) => setFilters({ ...filters, accountName: e.target.value })}
          onPressEnter={() => {
            setPage(1);
            fetchData();
          }}
          style={{ width: 160 }}
        />
        <RangePicker
          showTime
          onChange={(values) => {
            if (values && values[0] && values[1]) {
              setFilters({
                ...filters,
                startTime: values[0].toISOString(),
                endTime: values[1].toISOString(),
              });
            } else {
              const { startTime: _s, endTime: _e, ...rest } = filters;
              setFilters(rest);
            }
            setPage(1);
          }}
        />
        <Button
          icon={React.createElement(ReloadOutlined)}
          onClick={fetchData}
          loading={loading}
        >
          刷新
        </Button>
      </Space>

      <Table
        rowKey="id"
        columns={columns}
        dataSource={data}
        loading={loading}
        size="middle"
        scroll={{ x: 1200 }}
        pagination={{
          current: page,
          pageSize,
          total,
          showSizeChanger: true,
          showTotal: (t) => `共 ${t} 条`,
          onChange: (p, ps) => {
            setPage(p);
            setPageSize(ps);
          },
        }}
      />
    </div>
  );
};

export default EventsTab;