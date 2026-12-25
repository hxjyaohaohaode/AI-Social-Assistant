import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { App, Card, Button, Tree, Transfer, Tag, Space, Descriptions, Empty, Skeleton } from 'antd';
import type { DataNode, TreeProps } from 'antd/es/tree';
import type { TransferProps } from 'antd/es/transfer';
import { ArrowLeftOutlined, SaveOutlined, TeamOutlined, SafetyOutlined } from '@ant-design/icons';
import { useParams, useNavigate } from 'react-router-dom';
import type { RoleInfo, PermissionInfo, UserBrief } from '@/types/rbac';
import { MODULE_LABELS, PERMISSION_TYPE_LABELS } from '@/types/rbac';
import {
    getRole,
    getPermissions,
    getRoleUsers,
    updateRolePermissions,
    assignRoleUsers,
    getRbacUsers,
} from '@/services/rbac';
import TypeWriter from '@/components/TypeWriter';
import { parseOr, roleDetailSchema, permissionItemsSchema, userPageSchema, userItemsSchema } from '@/utils/schema-guard';

/**
 * 角色详情页 — 权限分配 + 用户分配。
 *
 * 设计意图：
 * 1. 权限树按"模块 → 类型 → 权限"三层组织，叶子节点 key 为权限代码
 * 2. 用户分配使用 Transfer 组件，左侧为全部用户，右侧为已分配用户
 * 3. super_admin 角色（permissions=['*']）权限树禁用编辑，仅可查看
 * 4. 权限/用户修改后需点击保存按钮才生效（避免频繁请求）
 *
 * 依据：《界面设计规范.md》第四章 4.6 极简扁平质感 + 第七章无边框透明体系
 */
const RoleDetailPage: React.FC = () => {
    const { id } = useParams<{ id: string }>();
    const { message } = App.useApp();
    const navigate = useNavigate();

    const [role, setRole] = useState<RoleInfo | null>(null);
    const [permissions, setPermissions] = useState<PermissionInfo[]>([]);
    const [allUsers, setAllUsers] = useState<UserBrief[]>([]);
    const [assignedUserIds, setAssignedUserIds] = useState<string[]>([]);
    const [checkedPermCodes, setCheckedPermCodes] = useState<string[]>([]);
    const [loading, setLoading] = useState(true);
    const [savingPerms, setSavingPerms] = useState(false);
    const [savingUsers, setSavingUsers] = useState(false);

    const isSuperAdmin = role?.code === 'super_admin';

    // ── 拉取数据 ──
    const loadAll = useCallback(async () => {
        if (!id) return;
        setLoading(true);
        try {
            const [roleRes, permRes, usersRes, assignedRes] = await Promise.all([
                getRole(id),
                getPermissions(),
                getRbacUsers({ page: 1, limit: 200 }),
                getRoleUsers(id),
            ]);
            // M-03: 四路响应逐一 schema 守卫，任一畸形数据进入稳定空态而非崩溃
            const role = parseOr(roleDetailSchema, roleRes.data, null, 'auth/roles/:id');
            const perms = parseOr(permissionItemsSchema, permRes.data, { items: [] }, 'auth/permissions').items;
            const allUserItems = parseOr(userPageSchema, usersRes.data, { items: [], total: 0 }, 'auth/users').items;
            const assignedItems = parseOr(userItemsSchema, assignedRes.data, { items: [] }, 'auth/roles/:id/users').items;
            setRole(role);
            setPermissions(perms);
            setAllUsers(allUserItems);
            setAssignedUserIds(assignedItems.map((u) => u.id));
            if (!role) {
                message.error('角色数据格式异常');
                return;
            }
            // super_admin 的 ['*'] 在前端展开为全部权限码
            const rolePerms = role.permissions;
            if (rolePerms.includes('*')) {
                setCheckedPermCodes(perms.map((p) => p.code));
            } else {
                setCheckedPermCodes(rolePerms);
            }
        } catch {
            message.error('加载角色详情失败');
        } finally {
            setLoading(false);
        }
    }, [id, message]);

    useEffect(() => {
        loadAll();
    }, [loadAll]);

    // ── 构建权限树数据 ──
    const treeData = useMemo<DataNode[]>(() => {
        // 按模块分组
        const moduleMap = new Map<string, PermissionInfo[]>();
        for (const p of permissions) {
            const arr = moduleMap.get(p.module) ?? [];
            arr.push(p);
            moduleMap.set(p.module, arr);
        }
        return Array.from(moduleMap.entries()).map(([moduleKey, perms]) => {
            // 模块内按类型分组
            const typeMap = new Map<PermissionInfo['type'], PermissionInfo[]>();
            for (const p of perms) {
                const arr = typeMap.get(p.type) ?? [];
                arr.push(p);
                typeMap.set(p.type, arr);
            }
            return {
                key: `module:${moduleKey}`,
                title: MODULE_LABELS[moduleKey] ?? moduleKey,
                children: Array.from(typeMap.entries()).map(([typeKey, typePerms]) => ({
                    key: `type:${moduleKey}:${typeKey}`,
                    title: PERMISSION_TYPE_LABELS[typeKey],
                    children: typePerms.map((p) => ({
                        key: p.code,
                        title: (
                            <Space size={4}>
                                <span>{p.name}</span>
                                <Tag style={{ marginInlineStart: 0, fontSize: 11 }}>{p.code}</Tag>
                            </Space>
                        ),
                    })),
                })),
            };
        });
    }, [permissions]);

    // ── 权限树勾选处理 ──
    const onCheck: TreeProps['onCheck'] = useCallback((checkedKeysValue: React.Key[] | { checked: React.Key[]; halfChecked: React.Key[] }) => {
        const keys = Array.isArray(checkedKeysValue) ? checkedKeysValue : checkedKeysValue.checked;
        // 仅保留叶子节点（权限码，不含 module: / type: 前缀）
        const leafKeys = keys.filter((k: React.Key) => typeof k === 'string' && !String(k).startsWith('module:') && !String(k).startsWith('type:')) as string[];
        setCheckedPermCodes(leafKeys);
    }, []);

    // ── 保存权限 ──
    const handleSavePerms = useCallback(async () => {
        if (!id) return;
        setSavingPerms(true);
        try {
            // super_admin 保存时还原为 ['*']
            const payload = isSuperAdmin ? ['*'] : checkedPermCodes;
            await updateRolePermissions(id, payload);
            message.success('权限更新成功');
        } catch {
            message.error('权限更新失败');
        } finally {
            setSavingPerms(false);
        }
    }, [id, isSuperAdmin, checkedPermCodes, message]);

    // ── 保存用户分配 ──
    const handleSaveUsers = useCallback(async () => {
        if (!id) return;
        setSavingUsers(true);
        try {
            await assignRoleUsers(id, assignedUserIds);
            message.success('用户分配更新成功');
        } catch {
            message.error('用户分配更新失败');
        } finally {
            setSavingUsers(false);
        }
    }, [id, assignedUserIds, message]);

    // ── Transfer 配置 ──
    const transferDataSource: TransferProps['dataSource'] = useMemo(
        () =>
            allUsers.map((u) => ({
                key: u.id,
                title: u.displayName || u.username,
                description: u.username,
                disabled: false,
            })),
        [allUsers],
    );

    const transferFilterOption: TransferProps['filterOption'] = useCallback(
        (inputValue: string, item: { title?: string; description?: string }) => {
            const title = item?.title ?? '';
            const desc = item?.description ?? '';
            return (String(title) + String(desc)).toLowerCase().includes(inputValue.toLowerCase());
        },
        [],
    );

    if (loading) {
        return (
            <div className="page-container" style={{ padding: 24 }}>
                <Skeleton active paragraph={{ rows: 8 }} />
            </div>
        );
    }

    if (!role) {
        return (
            <div className="page-container" style={{ padding: 24 }}>
                <Empty description="角色不存在或已被删除" />
                <Button type="link" icon={<ArrowLeftOutlined />} onClick={() => navigate('/settings/roles')}>
                    返回角色列表
                </Button>
            </div>
        );
    }

    return (
        <div className="page-container" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
            <Card>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                    <Space>
                        <Button
                            type="text"
                            icon={<ArrowLeftOutlined />}
                            onClick={() => navigate('/settings/roles')}
                        />
                        <TypeWriter text={role.name} speed={40} as="h2" style={{ margin: 0 }} />
                        {isSuperAdmin && <Tag color="gold">超级管理员</Tag>}
                    </Space>
                </div>
                <Descriptions size="small" column={2} style={{ marginTop: 12 }}>
                    <Descriptions.Item label="角色编码">{role.code}</Descriptions.Item>
                    <Descriptions.Item label="描述">{role.description || '-'}</Descriptions.Item>
                </Descriptions>
            </Card>

            <Card
                title={
                    <Space>
                        <SafetyOutlined />
                        <TypeWriter text="权限分配" speed={40} />
                    </Space>
                }
                extra={
                    <Button
                        type="primary"
                        icon={<SaveOutlined />}
                        loading={savingPerms}
                        onClick={handleSavePerms}
                        disabled={isSuperAdmin}
                    >
                        保存权限
                    </Button>
                }
            >
                {isSuperAdmin && (
                    <div style={{ marginBottom: 12 }}>
                        <Tag color="gold">超级管理员拥有全部权限，无需修改</Tag>
                    </div>
                )}
                <Tree
                    checkable
                    defaultExpandAll
                    checkedKeys={checkedPermCodes}
                    onCheck={onCheck}
                    treeData={treeData}
                    disabled={isSuperAdmin}
                />
            </Card>

            <Card
                title={
                    <Space>
                        <TeamOutlined />
                        <TypeWriter text="用户分配" speed={40} />
                    </Space>
                }
                extra={
                    <Button
                        type="primary"
                        icon={<SaveOutlined />}
                        loading={savingUsers}
                        onClick={handleSaveUsers}
                    >
                        保存用户
                    </Button>
                }
            >
                <Transfer
                    dataSource={transferDataSource}
                    targetKeys={assignedUserIds}
                    onChange={(targetKeys) => setAssignedUserIds(targetKeys.map(String))}
                    filterOption={transferFilterOption}
                    showSearch
                    listStyle={{ width: 320, height: 360 }}
                    titles={['可选用户', '已分配用户']}
                    render={(item) => (
                        <span>
                            {item?.title} <span style={{ color: '#8E8D89', fontSize: 12 }}>{item?.description}</span>
                        </span>
                    )}
                />
            </Card>
        </div>
    );
};

export default RoleDetailPage;
