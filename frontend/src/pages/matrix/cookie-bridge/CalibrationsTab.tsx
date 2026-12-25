/**
 * Tab 4: 校准记录 — OAuth vs Cookie 数据校准结果列表与差异详情。
 */
import React, { useCallback, useEffect, useState } from 'react';
import { App, Button, Input, Select, Space, Table, Tag, Typography } from 'antd';
import { EyeOutlined, ReloadOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import {
  cookieCalibrationApi,
  type CalibrationRecord,
  type CalibrationStatus,
  type CookiePlatform,
} from '@/services/cookie-bridge';
import type { ApiResponse } from '@/types/api';
import { safeDateText } from '@/utils/schema-guard';
import CalibrationDetailModal from './components/CalibrationDetailModal';
import {
  CALIBRATION_STATUS_COLOR,
  CALIBRATION_STATUS_LABEL,
  PLATFORM_COLOR,
  PLATFORM_LABEL,
} from './constants';
import type { CalibrationFilters } from './types';

const { Text } = Typography;

const CalibrationsTab: React.FC = () => {
  const { message } = App.useApp();
  const [data, setData] = useState<CalibrationRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [filters, setFilters] = useState<CalibrationFilters>({});
  const [detailRecord, setDetailRecord] = useState<CalibrationRecord | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await cookieCalibrationApi.listCalibrations({ page, pageSize, ...filters });
      const payload = (res as ApiResponse<{ items: CalibrationRecord[]; total: number }>).data;
      setData(payload.items);
      setTotal(payload.total);
    } catch (err) {
      message.error('查询校准记录失败');
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, filters, message]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const columns: ColumnsType<CalibrationRecord> = [
    {
      title: '校准状态',
      dataIndex: 'status',
      width: 130,
      render: (v: CalibrationStatus) => (
        <Tag color={CALIBRATION_STATUS_COLOR[v]}>{CALIBRATION_STATUS_LABEL[v]}</Tag>
      ),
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
      title: '最大差异',
      dataIndex: 'maxDiffPct',
      width: 110,
      render: (v: number, record) => {
        const pct = Number(v) || 0;
        const threshold = Number(record.diffThreshold) || 20;
        const isOver = pct > threshold;
        return (
          <Tag color={isOver ? 'error' : 'success'}>{pct.toFixed(2)}%</Tag>
        );
      },
    },
    {
      title: '差异阈值',
      dataIndex: 'diffThreshold',
      width: 100,
      render: (v: number) => <Text type="secondary">{Number(v).toFixed(0)}%</Text>,
    },
    {
      title: '告警',
      dataIndex: 'alertTriggered',
      width: 80,
      render: (v: boolean) => (v ? <Tag color="error">已告警</Tag> : <Tag>未告警</Tag>),
    },
    {
      title: '校准耗时',
      dataIndex: 'durationMs',
      width: 100,
      render: (v: number | null) => (v !== null ? `${v}ms` : '-'),
    },
    {
      title: '校准时间',
      dataIndex: 'calibratedAt',
      width: 160,
      render: (v: string) => safeDateText(v),
    },
    {
      title: '操作',
      key: 'actions',
      width: 80,
      render: (_, record) => (
        <Button
          size="small"
          icon={React.createElement(EyeOutlined)}
          onClick={() => setDetailRecord(record)}
        >
          详情
        </Button>
      ),
    },
  ];

  return (
    <div>
      <Space style={{ marginBottom: 16 }} wrap>
        <Select
          placeholder="校准状态"
          allowClear
          value={filters.status}
          onChange={(v) => {
            setFilters({ ...filters, status: v });
            setPage(1);
          }}
          style={{ minWidth: 140 }}
          options={(Object.keys(CALIBRATION_STATUS_LABEL) as CalibrationStatus[]).map((s) => ({
            label: CALIBRATION_STATUS_LABEL[s],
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

      <CalibrationDetailModal
        open={!!detailRecord}
        record={detailRecord}
        onClose={() => setDetailRecord(null)}
      />
    </div>
  );
};

export default CalibrationsTab;