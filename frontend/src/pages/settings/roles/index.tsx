import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { App, Card, Table, Button, Modal, Form, Input, Tag, Space, Popconfirm } from 'antd';
import { PlusOutlined, DeleteOutlined, EditOutlined, SafetyOutlined } from '@ant-design/icons';
import { ColumnsType } from 'antd/es/table';
import { useNavigate } from 'react-router-dom';
import { RoleInfo } from '@/types/rbac';
import { getRoles, createRole, updateRole, deleteRole } from '@/services/rbac';
import { parseOr, rolesSchema, safeArray, safeDateText } from '@/utils/schema-guard';
import TypeWriter from '@/components/TypeWriter';

/**
 * 角色管理列表页。
 *
 * 功能：
 * - 角色列表（Table + 新建/编辑/删除）
 * - 点击角色名称跳转详情页（权限分配 + 用户分配）
 * - super_admin 角色不可删除，仅可查看
 */
const RolesListPage: React.FC = () => {
    const { message } = App.useApp();
    const navigate = useNavigate();

    const [data, setData] = useState<RoleInfo[]>([]);
    const [loading, setLoading] = useState(false);
    const [modalVisible, setModalVisible] = useState(false);
    const [editingRole, setEditingRole] = useState<RoleInfo | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [form] = Form.useForm();

    const fetchRoles = useCallback(async () => {
        setLoading(true);
        try {
            const result = await getRoles();
            setData(parseOr(rolesSchema, result.data, [], 'auth/roles'));
        } catch {
            message.error('加载角色列表失败');
        } finally {
            setLoading(false);
        }
    }, [message]);

    useEffect(() => {
        fetchRoles();
    }, [fetchRoles]);

    const openAddModal = () => {
        setEditingRole(null);
        form.resetFields();
        setModalVisible(true);
    };

    const openEditModal = useCallback((record: RoleInfo) => {
        setEditingRole(record);
        form.setFieldsValue({
            name: record.name,
            code: record.code,
            description: record.description,
        });
        setModalVisible(true);
    }, [form]);

    const handleModalOk = async () => {
        try {
            const values = await form.validateFields();
            setSubmitting(true);
            if (editingRole) {
                await updateRole(editingRole.id, {
                    name: values.name,
                    description: values.description,
                });
                message.success('角色更新成功');
            } else {
                await createRole({
                    name: values.name,
                    code: values.code,
                    description: values.description,
                });
                message.success('角色创建成功');
            }
            setModalVisible(false);
            fetchRoles();
        } catch {
            message.error(editingRole ? '更新失败' : '创建失败');
        } finally {
            setSubmitting(false);
        }
    };

    const handleDelete = useCallback(async (id: string) => {
        try {
            await deleteRole(id);
            message.success('角色已删除');
            fetchRoles();
        } catch {
            message.error('删除失败');
        }
    }, [message, fetchRoles]);

    const columns: ColumnsType<RoleInfo> = useMemo(() => [
        {
            title: '角色名称',
            dataIndex: 'name',
            key: 'name',
            width: 150,
            render: (text: string, record: RoleInfo) => (
                <Button
                    type="link"
                    onClick={() => navigate(`/settings/roles/${record.id}`)}
                    style={{ padding: 0 }}
                >
                    {text}
                </Button>
            ),
        },
        { title: '角色编码', dataIndex: 'code', key: 'code', width: 140 },
        { title: '描述', dataIndex: 'description', key: 'description', ellipsis: true },
        {
            title: '权限数',
            key: 'permCount',
            width: 90,
            render: (_: unknown, record: RoleInfo) => {
                const perms = safeArray<string>(record.permissions);
                return <Tag color={perms.length > 0 ? 'blue' : 'default'}>{perms.includes('*') ? '全部' : perms.length}</Tag>;
            },
        },
        {
            title: '创建时间',
            dataIndex: 'createdAt',
            key: 'createdAt',
            width: 180,
            render: (text: string) => safeDateText(text),
        },
        {
            title: '操作',
            key: 'action',
            width: 200,
            render: (_: unknown, record: RoleInfo) => (
                <Space>
                    <Button
                        type="link"
                        size="small"
                        icon={React.createElement(SafetyOutlined)}
                        onClick={() => navigate(`/settings/roles/${record.id}`)}
                    >
                        权限配置
                    </Button>
                    <Button
                        type="link"
                        size="small"
                        icon={React.createElement(EditOutlined)}
                        onClick={() => openEditModal(record)}
                    >
                        编辑
                    </Button>
                    {record.code !== 'super_admin' && (
                        <Popconfirm
                            title="确定删除该角色？"
                            description="此操作不可撤销"
                            onConfirm={() => handleDelete(record.id)}
                            okText="确定"
                            cancelText="取消"
                        >
                            <Button type="link" size="small" danger icon={React.createElement(DeleteOutlined)}>
                                删除
                            </Button>
                        </Popconfirm>
                    )}
                </Space>
            ),
        },
    ], [navigate, openEditModal, handleDelete]);

    return (
        <div className="page-container">
            <Card
                title={<TypeWriter text="角色管理" speed={50} />}
                extra={
                    <Button type="primary" icon={React.createElement(PlusOutlined)} onClick={openAddModal}>
                        新建角色
                    </Button>
                }
            >
                <Table
                    columns={columns}
                    dataSource={data}
                    rowKey="id"
                    loading={loading}
                    pagination={false}
                    scroll={{ x: 900 }}
                    locale={{ emptyText: '暂无角色' }}
                />
            </Card>

            <Modal
                title={editingRole ? <TypeWriter text="编辑角色" speed={50} /> : <TypeWriter text="新建角色" speed={50} />}
                open={modalVisible}
                onOk={handleModalOk}
                onCancel={() => setModalVisible(false)}
                confirmLoading={submitting}
                destroyOnClose
            >
                <Form form={form} layout="vertical" preserve={false}>
                    <Form.Item name="name" label="角色名称" rules={[{ required: true, message: '请输入角色名称' }]}>
                        <Input placeholder="如：运营经理" />
                    </Form.Item>
                    {!editingRole && (
                        <Form.Item
                            name="code"
                            label="角色编码"
                            rules={[
                                { required: true, message: '请输入角色编码' },
                                { pattern: /^[a-z_]+$/, message: '仅允许小写字母和下划线' },
                            ]}
                        >
                            <Input placeholder="如：operator" disabled={!!editingRole} />
                        </Form.Item>
                    )}
                    <Form.Item name="description" label="角色描述">
                        <Input.TextArea placeholder="描述该角色的职责和权限范围" rows={3} />
                    </Form.Item>
                </Form>
            </Modal>
        </div>
    );
};

export default RolesListPage;
