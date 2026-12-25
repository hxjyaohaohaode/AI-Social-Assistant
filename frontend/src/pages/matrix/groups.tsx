import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { App, Card, Table, Button, Modal, Form, Input, Space } from 'antd';
import { PlusOutlined, DeleteOutlined, EditOutlined } from '@ant-design/icons';
import { getGroups, createGroup, updateGroup, deleteGroup } from '@/services/matrix';
import type { AccountGroup } from '@/types/account';
import TypeWriter from '@/components/TypeWriter';

const MatrixGroupsPage: React.FC = () => {
  const { message } = App.useApp();

  const [data, setData] = useState<AccountGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalVisible, setModalVisible] = useState(false);
  const [editingGroup, setEditingGroup] = useState<AccountGroup | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [form] = Form.useForm();

  // useCallback：使 fetchData 引用稳定，进而让 handleDelete 与 columns 的 useMemo 真正生效
  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const result = await getGroups();
      setData(result.data?.items ?? []);
    } catch {
      message.error('获取分组列表失败');
    } finally {
      setLoading(false);
    }
  }, [message]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  /** 打开新建模态框：重置表单与编辑态 */
  const handleOpenCreate = () => {
    setEditingGroup(null);
    form.resetFields();
    setModalVisible(true);
  };

  /** 打开编辑模态框：预填表单并标记当前编辑项 */
  const handleOpenEdit = useCallback((record: AccountGroup) => {
    setEditingGroup(record);
    form.setFieldsValue({
      name: record.name,
      description: record.description ?? '',
    });
    setModalVisible(true);
  }, [form]);

  /** 统一提交：根据 editingGroup 判断创建或更新 */
  const handleSubmit = async () => {
    try {
      const values = await form.validateFields();
      setSubmitting(true);
      if (editingGroup) {
        await updateGroup(editingGroup.id, values);
        message.success('更新成功');
      } else {
        await createGroup(values);
        message.success('创建成功');
      }
      setModalVisible(false);
      form.resetFields();
      setEditingGroup(null);
      fetchData();
    } catch {
      // validation error 或请求失败（请求失败由 axios 拦截器统一提示）
    } finally {
      setSubmitting(false);
    }
  };

  /** 关闭模态框时清空编辑态，避免下次打开残留旧数据 */
  const handleCancel = () => {
    setModalVisible(false);
    form.resetFields();
    setEditingGroup(null);
  };

  const handleDelete = useCallback(async (id: string) => {
    Modal.confirm({
      title: '确认删除',
      content: '确定要删除该分组吗？删除后组内账号不会被删除，但会失去该分组归属。',
      okType: 'danger',
      onOk: async () => {
        try {
          await deleteGroup(id);
          message.success('删除成功');
          fetchData();
        } catch {
          message.error('删除失败');
        }
      },
    });
  }, [message, fetchData]);

  const columns = useMemo(() => ([
    { title: '分组名称', dataIndex: 'name', key: 'name' },
    { title: '描述', dataIndex: 'description', key: 'description', render: (v: string) => v || '-' },
    // 修复2：后端 findAllGroups 现返回 accountCount（聚合查询），替代原 accountIds?.length（恒为 0）
    { title: '账号数量', dataIndex: 'accountCount', key: 'accountCount', render: (v: number) => v || 0 },
    { title: '创建时间', dataIndex: 'createdAt', key: 'createdAt' },
    {
      title: '操作',
      key: 'action',
      width: 160,
      render: (_: unknown, record: AccountGroup) => (
        <Space>
          <Button
            type="link"
            size="small"
            icon={React.createElement(EditOutlined)}
            onClick={() => handleOpenEdit(record)}
          >
            编辑
          </Button>
          <Button
            type="link"
            size="small"
            danger
            icon={React.createElement(DeleteOutlined)}
            onClick={() => handleDelete(record.id)}
          >
            删除
          </Button>
        </Space>
      ),
    },
  ]), [handleDelete, handleOpenEdit]);

  return (
    <div className="page-container">
      <Card
        title={<TypeWriter text="分组管理" speed={50} />}
        extra={
          <Button type="primary" icon={React.createElement(PlusOutlined)} onClick={handleOpenCreate}>
            新建分组
          </Button>
        }
      >
        <Table columns={columns} dataSource={data} rowKey="id" loading={loading} />
      </Card>
      <Modal
        title={<TypeWriter text={editingGroup ? '编辑分组' : '新建分组'} speed={50} delay={200} />}
        open={modalVisible}
        confirmLoading={submitting}
        onOk={handleSubmit}
        onCancel={handleCancel}
        okText={editingGroup ? '保存' : '创建'}
      >
        <Form form={form} layout="vertical">
          <Form.Item name="name" label="分组名称" rules={[{ required: true, message: '请输入分组名称' }]}>
            <Input placeholder="请输入分组名称" maxLength={50} />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea placeholder="请输入描述（可选）" rows={3} maxLength={200} showCount />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default MatrixGroupsPage;
