import React, { useEffect, useState, useMemo } from 'react';
import { Table, Tag } from 'antd';
import { getOperationLogs } from '@/services/matrix';
import type { AccountOperationLog } from '@/types/account';
import dayjs from 'dayjs';

const OperationLogTable: React.FC = () => {
  const [data, setData] = useState<AccountOperationLog[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const result = await getOperationLogs();
        setData(result.data?.items ?? []);
      } catch {
        setData([]);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

  const columns = useMemo(() => ([
    { title: '账号', dataIndex: 'accountNickname', key: 'accountNickname' },
    { title: '平台', dataIndex: 'platform', key: 'platform', render: (p: string) => <Tag>{p}</Tag> },
    { title: '操作类型', dataIndex: 'operationType', key: 'operationType', render: (t: string) => <Tag color="blue">{t}</Tag> },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      render: (s: string) => <Tag color={s === 'success' ? 'green' : 'red'}>{s}</Tag>,
    },
    { title: '详情', dataIndex: 'detail', key: 'detail', ellipsis: true },
    { title: '时间', dataIndex: 'createdAt', key: 'createdAt', width: 160, render: (v: string) => dayjs(v).format('YYYY-MM-DD HH:mm') },
  ]), []);

  return (
    <Table
      columns={columns}
      dataSource={data}
      rowKey="id"
      loading={loading}
      pagination={{ pageSize: 20 }}
      size="small"
    />
  );
};

export default OperationLogTable;
