/**
 * Tab 5: 降级追踪 — Cookie 桥接层处理的发布任务记录（OAuth 失败 → Cookie 降级）。
 */
import React, { useCallback, useEffect, useState } from 'react';
import { App, Button, Input, Select, Space, Table, Tag, Tooltip, Typography } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import {
  cookiePublishRecordApi,
  type CookiePlatform,
  type CookiePublishRecord,
  type CookiePublishSource,
} from '@/services/cookie-bridge';
import type { ApiResponse } from '@/types/api';
import { safeDateText } from '@/utils/schema-guard';
import { PLATFORM_COLOR, PLATFORM_LABEL, PUBLISH_SOURCE_COLOR, PUBLISH_SOURCE_LABEL } from './constants';
import type { PublishRecordFilters } from './types';

const { Text } = Typography;

const PublishRecordsTab: React.FC = () => {
  const { message } = App.useApp();
  const [data, setData] = useState<CookiePublishRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [filters, setFilters] = useState<PublishRecordFilters>({});

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await cookiePublishRecordApi.listPublishRecords({ page, pageSize, ...filters });
      const payload = (res as ApiResponse<{ items: CookiePublishRecord[]; total: number }>).data;
      setData(payload.items);
      setTotal(payload.total);
    } catch (err) {
      message.error('查询发布记录失败');
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, filters, message]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const columns: ColumnsType<CookiePublishRecord> = [
    {
      title: '发布来源',
      dataIndex: 'publishSource',
      width: 130,
      render: (v: CookiePublishSource) => (
        <Tag color={PUBLISH_SOURCE_COLOR[v]}>{PUBLISH_SOURCE_LABEL[v]}</Tag>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 110,
      render: (v: string) => {
        const color =
          v === 'success' ? 'success' :
          v === 'failed' || v === 'timeout' ? 'error' :
          v === 'running' || v === 'retrying' ? 'processing' : 'default';
        return <Tag color={color}>{v}</Tag>;
      },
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
      render: (v: string) => <Text strong>{v}</Text>,
    },
    {
      title: '标题',
      dataIndex: 'title',
      ellipsis: true,
      render: (v: string) => <Text>{v}</Text>,
    },
    {
      title: '平台内容 ID',
      dataIndex: 'platformContentId',
      width: 140,
      render: (v: string | null) =>
        v ? (
          <Tooltip title={v}>
            <Text code style={{ fontSize: 11 }}>{v.substring(0, 12)}...</Text>
          </Tooltip>
        ) : (
          <Text type="secondary">-</Text>
        ),
    },
    {
      title: '重试',
      dataIndex: 'retryCount',
      width: 70,
      render: (v: number) => (v > 0 ? <Tag color="warning">{v}</Tag> : <Text type="secondary">0</Text>),
    },
    {
      title: '降级结果',
      key: 'fallback',
      width: 200,
      render: (_, record) => {
        const oauthOk = record.oauthResult?.success;
        const cookieOk = record.cookieResult?.success;
        if (record.publishSource === 'oauth' && oauthOk) {
          return <Tag color="success">OAuth 成功</Tag>;
        }
        if (record.publishSource === 'cookie' || record.publishSource === 'cookie_only') {
          return (
            <Space size="small">
              {record.oauthResult && (
                <Tag color={oauthOk ? 'success' : 'error'}>OAuth {oauthOk ? '✓' : '✗'}</Tag>
              )}
              <Tag color={cookieOk ? 'success' : 'error'}>Cookie {cookieOk ? '✓' : '✗'}</Tag>
            </Space>
          );
        }
        return <Text type="secondary">-</Text>;
      },
    },
    {
      title: '发布时间',
      dataIndex: 'publishedAt',
      width: 160,
      render: (v: string | null) => (v ? safeDateText(v) : '-'),
    },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      width: 160,
      render: (v: string) => safeDateText(v),
    },
  ];

  return (
    <div>
      <Space style={{ marginBottom: 16 }} wrap>
        <Select
          placeholder="发布来源"
          allowClear
          value={filters.publishSource}
          onChange={(v) => {
            setFilters({ ...filters, publishSource: v });
            setPage(1);
          }}
          style={{ minWidth: 140 }}
          options={(Object.keys(PUBLISH_SOURCE_LABEL) as CookiePublishSource[]).map((s) => ({
            label: PUBLISH_SOURCE_LABEL[s],
            value: s,
          }))}
        />
        <Select
          placeholder="状态"
          allowClear
          value={filters.status}
          onChange={(v) => {
            setFilters({ ...filters, status: v });
            setPage(1);
          }}
          style={{ minWidth: 120 }}
          options={[
            { label: '成功', value: 'success' },
            { label: '失败', value: 'failed' },
            { label: '超时', value: 'timeout' },
            { label: '运行中', value: 'running' },
            { label: '重试中', value: 'retrying' },
            { label: '待处理', value: 'pending' },
          ]}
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
        scroll={{ x: 1400 }}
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

export default PublishRecordsTab;