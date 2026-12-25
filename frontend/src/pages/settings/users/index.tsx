import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { App, Card, Table, Button, Modal, Checkbox, Tag, Space, Input, Tooltip } from 'antd';
import { ReloadOutlined, UserOutlined, SafetyOutlined, SearchOutlined } from '@ant-design/icons';
import type { ColumnsType, TablePaginationConfig } from 'antd/es/table';
import type { UserBrief, RoleInfo } from '@/types/rbac';
import { getRbacUsers, assignUserRoles, getRoles } from '@/services/rbac';
import TypeWriter from '@/components/TypeWriter';
import EmptyState from '@/components/EmptyState';
import { parseOr, rolesSchema, userPageSchema, safeArray } from '@/utils/schema-guard';

/**
 * 用户管理列表页 — 用户查看 + 角色分配。
 *
 * 设计意图：
 * 1. 分页展示所有用户（默认 10 条/页）
 * 2. 支持按用户名/邮箱搜索（前端过滤当前页数据）
 * 3. 点击"分配角色"打开弹窗，使用 Checkbox.Group 选择多个角色
 * 4. 角色展示用彩色 Tag，super_admin 用金色标记
 *
 * 依据：《界面设计规范.md》第四章 4.6 极简扁平质感 + 第六章 Spring 动画
 */
const UsersListPage: React.FC = () => {
    const { message } = App.useApp();

    const [data, setData] = useState<UserBrief[]>([]);
    const [roles, setRoles] = useState<RoleInfo[]>([]);
    const [loading, setLoading] = useState(false);
    const [pagination, setPagination] = useState<TablePaginationConfig>({
        current: 1,
        pageSize: 10,
        total: 0,
    });
    const [searchKeyword, setSearchKeyword] = useState('');
    const [modalVisible, setModalVisible] = useState(false);
    const [editingUser, setEditingUser] = useState<UserBrief | null>(null);
    const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>([]);
    const [submitting, setSubmitting] = useState(false);

    // ── 拉取用户列表 ──
    const fetchUsers = useCallback(async (page = 1, limit = 10) => {
        setLoading(true);
        try {
            const result = await getRbacUsers({ page, limit });
            const page_ = parseOr(userPageSchema, result.data, { items: [], total: 0 }, 'auth/users');
            setData(page_.items);
            setPagination((prev) => ({
                ...prev,
                current: page,
                pageSize: limit,
                total: page_.total,
            }));
        } catch {
            message.error('加载用户列表失败');
        } finally {
            setLoading(false);
        }
    }, [message]);

    // ── 拉取角色列表（用于 Checkbox.Group）──
    const fetchRoles = useCallback(async () => {
        try {
            const result = await getRoles();
            setRoles(parseOr(rolesSchema, result.data, [], 'auth/roles'));
        } catch {
            message.error('加载角色列表失败');
        }
    }, [message]);

    useEffect(() => {
        fetchUsers(1, 10);
        fetchRoles();
    }, [fetchUsers, fetchRoles]);

    // ── 前端搜索过滤（在当前页数据内） ──
    const filteredData = useMemo(() => {
        if (!searchKeyword.trim()) return data;
        const kw = searchKeyword.toLowerCase();
        return data.filter((u) =>
            u.username.toLowerCase().includes(kw) ||
            u.email.toLowerCase().includes(kw) ||
            (u.displayName || '').toLowerCase().includes(kw),
        );
    }, [data, searchKeyword]);

    // ── 打开角色分配弹窗 ──
    const openAssignModal = useCallback((record: UserBrief) => {
        setEditingUser(record);
        // 用户当前角色名匹配到角色 ID
        const userRoleNames = safeArray<string>(record.roles);
        const roleIds = roles
            .filter((r) => userRoleNames.includes(r.name) || userRoleNames.includes(r.code))
            .map((r) => r.id);
        setSelectedRoleIds(roleIds);
        setModalVisible(true);
    }, [roles]);

    // ── 保存角色分配 ──
    const handleAssignRoles = useCallback(async () => {
        if (!editingUser) return;
        setSubmitting(true);
        try {
            await assignUserRoles(editingUser.id, selectedRoleIds);
            message.success('角色分配成功');
            setModalVisible(false);
            // 刷新当前页
            fetchUsers(pagination.current, pagination.pageSize);
        } catch {
            message.error('角色分配失败');
        } finally {
            setSubmitting(false);
        }
    }, [editingUser, selectedRoleIds, message, fetchUsers, pagination]);

    // ── 表格分页变更 ──
    const handleTableChange = useCallback((pag: TablePaginationConfig) => {
        fetchUsers(pag.current, pag.pageSize);
    }, [fetchUsers]);

    // ── 角色颜色映射 ──
    const getRoleColor = useCallback((roleName: string): string => {
        if (roleName === 'super_admin' || roleName === '超级管理员') return 'gold';
        if (roleName === 'admin' || roleName === '管理员') return 'red';
        if (roleName === 'operator' || roleName === '运营') return 'blue';
        if (roleName === 'creator' || roleName === '创作者') return 'green';
        return 'default';
    }, []);

    const columns: ColumnsType<UserBrief> = useMemo(() => [
        {
            title: '用户名',
            dataIndex: 'username',
            key: 'username',
            width: 140,
            render: (text: string) => (
                <Space>
                    <UserOutlined style={{ color: '#4A6FA5' }} />
                    <span style={{ fontWeight: 500 }}>{text}</span>
                </Space>
            ),
        },
        { title: '显示名', dataIndex: 'displayName', key: 'displayName', width: 140, ellipsis: true },
        { title: '邮箱', dataIndex: 'email', key: 'email', width: 200, ellipsis: true },
        {
            title: '状态',
            dataIndex: 'isActive',
            key: 'isActive',
            width: 80,
            render: (active: boolean) => (
                <Tag color={active ? 'success' : 'default'}>{active ? '启用' : '禁用'}</Tag>
            ),
        },
        {
            title: '角色',
            dataIndex: 'roles',
            key: 'roles',
            ellipsis: true,
            render: (roleNames: string[]) => {
                const names = safeArray<string>(roleNames);
                return (
                <Space size={4} wrap>
                    {names.length === 0 ? (
                        <Tag>未分配</Tag>
                    ) : (
                        names.map((name) => (
                            <Tag key={name} color={getRoleColor(name)}>{name}</Tag>
                        ))
                    )}
                </Space>
                );
            },
        },
        {
            title: '操作',
            key: 'action',
            width: 120,
            render: (_: unknown, record: UserBrief) => (
                <Button
                    type="link"
                    size="small"
                    icon={<SafetyOutlined />}
                    onClick={() => openAssignModal(record)}
                >
                    分配角色
                </Button>
            ),
        },
    ], [openAssignModal, getRoleColor]);

    return (
        <div className="page-container">
            <Card
                title={<TypeWriter text="用户管理" speed={50} />}
                extra={
                    <Space>
                        <Input
                            placeholder="搜索用户名/邮箱"
                            prefix={<SearchOutlined style={{ color: '#8E8D89' }} />}
                            allowClear
                            value={searchKeyword}
                            onChange={(e) => setSearchKeyword(e.target.value)}
                            style={{ width: 220 }}
                        />
                        <Button
                            icon={<ReloadOutlined />}
                            onClick={() => fetchUsers(pagination.current, pagination.pageSize)}
                        >
                            刷新
                        </Button>
                    </Space>
                }
            >
                <Table
                    columns={columns}
                    dataSource={filteredData}
                    rowKey="id"
                    loading={loading}
                    pagination={{
                        ...pagination,
                        showSizeChanger: true,
                        showQuickJumper: true,
                        showTotal: (total) => `共 ${total} 条`,
                    }}
                    onChange={handleTableChange}
                    scroll={{ x: 800 }}
                    locale={{
                        emptyText: (
                            <EmptyState
                                preset={searchKeyword ? 'no-result' : 'no-data'}
                                type="data"
                                title={searchKeyword ? '未找到匹配用户' : '暂无用户'}
                                description={searchKeyword
                                    ? `没有找到包含「${searchKeyword}」的用户，可尝试更换关键词`
                                    : '系统暂时没有用户数据，可联系管理员创建账号'}
                                retryText="刷新"
                                onRetry={() => fetchUsers(pagination.current, pagination.pageSize)}
                            />
                        ),
                    }}
                />
            </Card>

            <Modal
                title={
                    <Space>
                        <SafetyOutlined />
                        <TypeWriter text={`分配角色 - ${editingUser?.username ?? ''}`} speed={30} />
                    </Space>
                }
                open={modalVisible}
                onOk={handleAssignRoles}
                onCancel={() => setModalVisible(false)}
                confirmLoading={submitting}
                destroyOnClose
            >
                <div style={{ padding: '12px 0' }}>
                    <p style={{ color: '#6B6A66', marginBottom: 12 }}>
                        为用户 <strong>{editingUser?.displayName || editingUser?.username}</strong> 选择角色，可多选。
                    </p>
                    <Checkbox.Group
                        value={selectedRoleIds}
                        onChange={(checkedValues) => setSelectedRoleIds(checkedValues as string[])}
                        style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
                    >
                        {roles.map((role) => (
                            <Checkbox key={role.id} value={role.id}>
                                <Space>
                                    <span>{role.name}</span>
                                    <Tag color={getRoleColor(role.name)} style={{ marginInlineStart: 0 }}>
                                        {role.code}
                                    </Tag>
                                    {role.code === 'super_admin' && (
                                        <Tooltip title="超级管理员拥有全部权限">
                                            <Tag color="gold">高危</Tag>
                                        </Tooltip>
                                    )}
                                </Space>
                            </Checkbox>
                        ))}
                    </Checkbox.Group>
                </div>
            </Modal>
        </div>
    );
};

export default UsersListPage;
