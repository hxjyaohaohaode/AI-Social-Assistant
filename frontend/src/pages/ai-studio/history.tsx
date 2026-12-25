import React, { useEffect, useState, useMemo } from 'react';
import { Card, Table, Tag, Select, Space, DatePicker } from 'antd';
import { getAiTasks } from '@/services/ai';
import type { AiTask, AiTaskType, AiTaskStatus } from '@/types/ai';
import dayjs from 'dayjs';
import SkeletonList from '@/components/SkeletonList';
import EmptyState from '@/components/EmptyState';
import TypeWriter from '@/components/TypeWriter';

const { RangePicker } = DatePicker;

const typeLabels: Record<AiTaskType, string> = {
  copywriting: '文案',
  image_generation: '图片',
  video_generation: '视频',
  video_pipeline: '视频流水线',
};

const statusColors: Record<AiTaskStatus, string> = {
  pending: 'default',
  submitted: 'processing',
  processing: 'processing',
  completed: 'success',
  failed: 'error',
};

const statusLabels: Record<AiTaskStatus, string> = {
  pending: '待处理',
  submitted: '已提交',
  processing: '处理中',
  completed: '已完成',
  failed: '失败',
};

const AIHistoryPage: React.FC = () => {
  const [data, setData] = useState<AiTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState<AiTaskType | undefined>();
  const [statusFilter, setStatusFilter] = useState<AiTaskStatus | undefined>();
  const [dateRange, setDateRange] = useState<[string, string] | undefined>();

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      try {
        const result = await getAiTasks({
          taskType: typeFilter,
          status: statusFilter,
          startDate: dateRange?.[0],
          endDate: dateRange?.[1],
        });
        setData(result.data?.items ?? []);
      } catch (err) {
        console.error('[AI History] 加载历史失败:', err);
        setData([]);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, [typeFilter, statusFilter, dateRange]);

  const columns = useMemo(() => ([
    {
      title: '类型',
      dataIndex: 'taskType',
      key: 'taskType',
      width: 80,
      render: (taskType: AiTaskType) => <Tag>{typeLabels[taskType] || taskType}</Tag>,
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 100,
      render: (status: AiTaskStatus) => <Tag color={statusColors[status] || 'default'}>{statusLabels[status] || status}</Tag>,
    },
    {
      title: '进度',
      dataIndex: 'progress',
      key: 'progress',
      width: 80,
      render: (progress: number) => `${progress ?? 0}%`,
    },
    {
      title: '费用',
      dataIndex: 'cost',
      key: 'cost',
      width: 80,
      render: (cost: number) => `¥${(cost ?? 0).toFixed(2)}`,
    },
    {
      title: '提供商',
      dataIndex: 'provider',
      key: 'provider',
      width: 100,
    },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 160,
      render: (val: string) => val ? dayjs(val).format('YYYY-MM-DD HH:mm') : '-',
    },
  ]), []);

  return (
    <div className="page-container">
      <Card title={<TypeWriter text="AI生成历史" speed={50} />}>
        <Space style={{ marginBottom: 16 }} wrap>
          <Select
            placeholder="类型筛选"
            allowClear
            value={typeFilter}
            onChange={setTypeFilter}
            style={{ width: 120 }}
            options={Object.entries(typeLabels).map(([value, label]) => ({ value, label }))}
          />
          <Select
            placeholder="状态筛选"
            allowClear
            value={statusFilter}
            onChange={setStatusFilter}
            style={{ width: 120 }}
            options={Object.entries(statusLabels).map(([value, label]) => ({ value, label }))}
          />
          <RangePicker
            onChange={(_dates, dateStrings) => {
              if (dateStrings && dateStrings[0] && dateStrings[1]) {
                setDateRange([dateStrings[0], dateStrings[1]]);
              } else {
                setDateRange(undefined);
              }
            }}
            placeholder={['开始日期', '结束日期']}
          />
        </Space>
        <Table
          columns={columns}
          dataSource={data}
          rowKey="id"
          loading={false}
          locale={{ emptyText: <EmptyState description="暂无AI生成历史" /> }}
          pagination={{ pageSize: 20 }}
        />
        {loading && <SkeletonList rows={6} />}
      </Card>
    </div>
  );
};

export default AIHistoryPage;
