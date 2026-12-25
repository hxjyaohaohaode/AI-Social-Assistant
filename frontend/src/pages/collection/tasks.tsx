import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { App, Card, Table, Button, Space, Tag, Modal } from 'antd';
import { PlusOutlined, PlayCircleOutlined, DeleteOutlined } from '@ant-design/icons';
import { getCollectionTasks, deleteCollectionTask, executeCollection } from '@/services/collection';
import type { CollectionTask } from '@/services/collection';
import TaskConfigForm from './components/TaskConfigForm';
import TypeWriter from '@/components/TypeWriter';

const CollectionTasksPage: React.FC = () => {
  const { message } = App.useApp();

  const [data, setData] = useState<CollectionTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalVisible, setModalVisible] = useState(false);
  const [editingTask, setEditingTask] = useState<CollectionTask | null>(null);

  // useCallback：使 fetchData 引用稳定，进而让 handleExecute/handleDelete 与 columns 的 useMemo 真正生效
  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const result = await getCollectionTasks();
      setData(result.data?.items ?? []);
    } catch {
      message.error('获取采集任务失败');
    } finally {
      setLoading(false);
    }
  }, [message]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleExecute = useCallback(async (id: string) => {
    try {
      await executeCollection(id);
      message.success('采集任务已执行');
      fetchData();
    } catch {
      message.error('执行失败');
    }
  }, [message, fetchData]);

  const handleDelete = useCallback(async (id: string) => {
    Modal.confirm({
      title: '确认删除',
      content: '确定要删除该采集任务吗？',
      onOk: async () => {
        try {
          await deleteCollectionTask(id);
          message.success('删除成功');
          fetchData();
        } catch {
          message.error('删除失败');
        }
      },
    });
  }, [message, fetchData]);

  const columns = useMemo(() => ([
    { title: '任务名称', dataIndex: 'name', key: 'name' },
    { title: '平台', dataIndex: 'platform', key: 'platform', render: (p: string) => <Tag>{p}</Tag> },
    { title: '类型', dataIndex: 'taskType', key: 'taskType', render: (t: string) => <Tag color="blue">{t}</Tag> },
    {
      title: '状态',
      dataIndex: 'isEnabled',
      key: 'isEnabled',
      render: (enabled: boolean) => <Tag color={enabled ? 'green' : 'default'}>{enabled ? '启用' : '停用'}</Tag>,
    },
    { title: '上次执行', dataIndex: 'lastRunAt', key: 'lastRunAt', render: (v: string) => v || '-' },
    { title: '下次执行', dataIndex: 'nextRunAt', key: 'nextRunAt', render: (v: string) => v || '-' },
    {
      title: '操作',
      key: 'action',
      width: 180,
      render: (_: unknown, record: CollectionTask) => (
        <Space>
          <Button type="link" size="small" icon={React.createElement(PlayCircleOutlined)} onClick={() => handleExecute(record.id)}>执行</Button>
          <Button type="link" size="small" onClick={() => { setEditingTask(record); setModalVisible(true); }}>编辑</Button>
          <Button type="link" size="small" danger icon={React.createElement(DeleteOutlined)} onClick={() => handleDelete(record.id)}>删除</Button>
        </Space>
      ),
    },
  ]), [handleExecute, handleDelete]);

  return (
    <div className="page-container">
      <Card
        title={<TypeWriter text="采集任务" speed={50} />}
        extra={
          <Button type="primary" icon={React.createElement(PlusOutlined)} onClick={() => { setEditingTask(null); setModalVisible(true); }}>
            新建任务
          </Button>
        }
      >
        <Table columns={columns} dataSource={data} rowKey="id" loading={loading} />
      </Card>
      <TaskConfigForm
        visible={modalVisible}
        editingTask={editingTask}
        onClose={() => { setModalVisible(false); setEditingTask(null); }}
        onSuccess={() => { setModalVisible(false); setEditingTask(null); fetchData(); }}
      />
    </div>
  );
};

export default CollectionTasksPage;
