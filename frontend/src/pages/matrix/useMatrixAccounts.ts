import { useEffect, useState, useCallback, useRef } from 'react';
import { App } from 'antd';
import {
    getAccounts, checkAccountHealth, syncAccount, syncAllAccounts, deleteAccount,
    unbindAccount, authorizeOAuth, getGroups, assignAccountsToGroup,
    batchSetAccountStatus, batchRefreshToken, exportAccounts,
} from '@/services/matrix';
import type { PlatformAccount, Platform, AccountGroup, AccountStatus } from '@/types/account';
import { SEARCH_DEBOUNCE_MS } from './constants';
import { downloadBlob } from './utils/blobDownload';

/**
 * 矩阵账号管理页状态与事件管理 Hook。
 * 设计意图：将账号 CRUD、批量操作（分组/启停/刷新/导出）、防抖搜索等逻辑
 * 与视图渲染解耦，使 accounts.tsx 仅承载布局与组件组合。
 *
 * 关键设计：
 * 1. 防抖搜索：keyword 变化后延迟 SEARCH_DEBOUNCE_MS 才更新 debouncedKeyword
 * 2. 同步中状态用 Set 跟踪多个账号的并发同步
 * 3. 批量启停/刷新走 modal.confirm 二次确认（危险/重要操作）
 */
export const useMatrixAccounts = () => {
    const { message, modal } = App.useApp();
    const [data, setData] = useState<PlatformAccount[]>([]);
    const [loading, setLoading] = useState(true);
    const [platformFilter, setPlatformFilter] = useState<Platform | undefined>();
    const [keyword, setKeyword] = useState('');
    const [debouncedKeyword, setDebouncedKeyword] = useState('');
    const [modalOpen, setModalOpen] = useState(false);
    const [editModalOpen, setEditModalOpen] = useState(false);
    const [editingAccount, setEditingAccount] = useState<PlatformAccount | null>(null);
    const [cookieModalOpen, setCookieModalOpen] = useState(false);
    const [cookieAccount, setCookieAccount] = useState<PlatformAccount | null>(null);
    const [syncingIds, setSyncingIds] = useState<Set<string>>(new Set());

    // ── 任务2：批量操作状态 ──
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [batchGroupOpen, setBatchGroupOpen] = useState(false);
    const [groups, setGroups] = useState<AccountGroup[]>([]);
    const [targetGroupId, setTargetGroupId] = useState<string | undefined>();
    const [batchGroupLoading, setBatchGroupLoading] = useState(false);
    const [batchStatusLoading, setBatchStatusLoading] = useState(false);
    const [batchRefreshLoading, setBatchRefreshLoading] = useState(false);
    const [batchExportLoading, setBatchExportLoading] = useState(false);

    // 防抖：keyword 变化后延迟 SEARCH_DEBOUNCE_MS 才更新 debouncedKeyword，避免逐字请求
    const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => {
        if (debounceTimer.current) clearTimeout(debounceTimer.current);
        debounceTimer.current = setTimeout(() => {
            setDebouncedKeyword(keyword);
        }, SEARCH_DEBOUNCE_MS);
        return () => {
            if (debounceTimer.current) clearTimeout(debounceTimer.current);
        };
    }, [keyword]);

    const fetchData = useCallback(async () => {
        setLoading(true);
        try {
            const result = await getAccounts({ platform: platformFilter, keyword: debouncedKeyword || undefined });
            const items = result.data?.items ?? (Array.isArray(result.data) ? result.data : []);
            setData(items);
        } catch {
            message.error('获取账号列表失败');
        } finally {
            setLoading(false);
        }
    }, [platformFilter, debouncedKeyword, message]);

    useEffect(() => {
        fetchData();
    }, [fetchData]);

    const handleHealthCheck = async (accountId: string) => {
        try {
            await checkAccountHealth(accountId);
            message.success('健康检查完成');
            fetchData();
        } catch {
            message.error('健康检查失败');
        }
    };

    const handleSync = async (accountId: string) => {
        setSyncingIds((prev) => new Set(prev).add(accountId));
        try {
            await syncAccount(accountId);
            message.success('数据同步完成');
            fetchData();
        } catch {
            message.error('同步失败，可能需要重新授权绑定');
        } finally {
            setSyncingIds((prev) => {
                const next = new Set(prev);
                next.delete(accountId);
                return next;
            });
        }
    };

    const handleSyncAll = async () => {
        const activeAccounts = data.filter((a) => a.accountStatus === 'active');
        if (activeAccounts.length === 0) {
            message.warning('没有可同步的账号');
            return;
        }
        message.loading({ content: `正在同步 ${activeAccounts.length} 个账号...`, key: 'syncAll', duration: 0 });
        try {
            const result = await syncAllAccounts();
            message.destroy('syncAll');
            const synced = result.data?.synced ?? 0;
            const failed = result.data?.failed ?? 0;
            if (failed > 0) {
                message.warning(`同步完成：${synced} 个成功，${failed} 个失败`);
            } else {
                message.success(`同步完成：${synced} 个账号成功`);
            }
        } catch {
            message.destroy('syncAll');
            message.error('批量同步失败');
        }
        fetchData();
    };

    const handleEdit = (account: PlatformAccount) => { setEditingAccount(account); setEditModalOpen(true); };
    const handleCookieUpdate = (account: PlatformAccount) => { setCookieAccount(account); setCookieModalOpen(true); };

    const handleDelete = async (account: PlatformAccount) => {
        try {
            await deleteAccount(account.id);
            message.success(`已解绑账号「${account.displayName || account.platform}」`);
            fetchData();
        } catch {
            message.error('解绑失败，请稍后重试');
        }
    };

    /** 绑定 Cookie — 复用 CookieUpdateModal 粘贴 cookie */
    const handleBindCookie = (account: PlatformAccount) => { setCookieAccount(account); setCookieModalOpen(true); };

    /** OAuth 授权 — 调用后端生成授权URL并跳转 */
    const handleBindOAuth = async (account: PlatformAccount) => {
        try {
            const result = await authorizeOAuth({ platform: account.platform });
            const authUrl = result.data?.authUrl;
            if (authUrl) {
                message.loading('即将跳转到 OAuth 授权页...', 1.5);
                setTimeout(() => {
                    window.open(authUrl, '_blank', 'noopener,noreferrer,width=600,height=700');
                }, 1500);
            } else {
                message.warning(result.data?.message || '该平台暂不支持 OAuth 授权，请使用 Cookie 绑定');
            }
        } catch {
            message.error('发起 OAuth 授权失败');
        }
    };

    /** 解绑凭证 — 仅清除 cookie/token，保留账号基础信息 */
    const handleUnbind = async (account: PlatformAccount) => {
        try {
            await unbindAccount(account.id);
            message.success(`已解绑账号「${account.displayName || account.platform}」的授权凭证`);
            fetchData();
        } catch {
            message.error('解绑凭证失败，请稍后重试');
        }
    };

    /** 切换单个选中、批量分组、批量状态/刷新/导出 — 见各 useCallback */
    const toggleSelect = useCallback((id: string) => {
        setSelectedIds((prev) => prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]);
    }, []);

    const openBatchGroupModal = useCallback(async () => {
        if (selectedIds.length === 0) {
            message.warning('请先选择要分组的账号');
            return;
        }
        try {
            const result = await getGroups(1, 100);
            const items = result.data?.items ?? [];
            setGroups(items);
            setTargetGroupId(items[0]?.id);
            setBatchGroupOpen(true);
        } catch {
            message.error('加载分组列表失败');
        }
    }, [selectedIds.length, message]);

    const submitBatchGroup = useCallback(async () => {
        if (!targetGroupId) {
            message.warning('请选择目标分组');
            return;
        }
        setBatchGroupLoading(true);
        try {
            const result = await assignAccountsToGroup(targetGroupId, selectedIds);
            message.success(`已将 ${result.data.assigned} 个账号分配到分组`);
            setBatchGroupOpen(false);
            setSelectedIds([]);
            fetchData();
        } catch {
            message.error('批量分组失败');
        } finally {
            setBatchGroupLoading(false);
        }
    }, [targetGroupId, selectedIds, message, fetchData]);

    /** 批量设置状态（启用/停用）— 二次确认 */
    const handleBatchStatus = useCallback((status: AccountStatus) => {
        if (selectedIds.length === 0) {
            message.warning('请先选择账号');
            return;
        }
        const actionLabel = status === 'active' ? '启用' : '停用';
        modal.confirm({
            title: `批量${actionLabel}账号`,
            content: `确定要${actionLabel}选中的 ${selectedIds.length} 个账号吗？`,
            okText: `确认${actionLabel}`,
            cancelText: '取消',
            onOk: async () => {
                setBatchStatusLoading(true);
                try {
                    const result = await batchSetAccountStatus({ ids: selectedIds, status });
                    const data = result.data;
                    message.success(`已${actionLabel} ${data.updated} 个账号${data.failed > 0 ? `，失败 ${data.failed} 个` : ''}`);
                    setSelectedIds([]);
                    fetchData();
                } catch {
                    message.error(`批量${actionLabel}失败`);
                } finally {
                    setBatchStatusLoading(false);
                }
            },
        });
    }, [selectedIds, modal, message, fetchData]);

    /** 批量刷新 token — 二次确认 */
    const handleBatchRefresh = useCallback(() => {
        if (selectedIds.length === 0) {
            message.warning('请先选择要刷新 token 的账号');
            return;
        }
        modal.confirm({
            title: '批量刷新 OAuth Token',
            content: `将对选中的 ${selectedIds.length} 个账号发起 OAuth token 刷新。仅对 OAuth 绑定的账号有效，Cookie 绑定的账号将被跳过。`,
            okText: '确认刷新',
            cancelText: '取消',
            onOk: async () => {
                setBatchRefreshLoading(true);
                try {
                    const result = await batchRefreshToken({ ids: selectedIds });
                    const data = result.data;
                    message.success(`已刷新 ${data.refreshed} 个账号 token${data.failed > 0 ? `，失败 ${data.failed} 个` : ''}`);
                    setSelectedIds([]);
                    fetchData();
                } catch {
                    message.error('批量刷新 token 失败');
                } finally {
                    setBatchRefreshLoading(false);
                }
            },
        });
    }, [selectedIds, modal, message, fetchData]);

    const handleBatchExport = useCallback(async () => {
        if (selectedIds.length === 0) {
            message.warning('请先选择要导出的账号');
            return;
        }
        setBatchExportLoading(true);
        try {
            const blob = await exportAccounts(selectedIds);
            downloadBlob(blob, `accounts-export-${Date.now()}.csv`);
            message.success(`已导出 ${selectedIds.length} 个账号`);
        } catch {
            message.error('导出失败，请稍后重试');
        } finally {
            setBatchExportLoading(false);
        }
    }, [selectedIds, message]);

    return {
        data, loading, keyword, debouncedKeyword, platformFilter,
        modalOpen, editModalOpen, editingAccount, cookieModalOpen, cookieAccount, syncingIds,
        selectedIds, batchGroupOpen, groups, targetGroupId,
        batchGroupLoading, batchStatusLoading, batchRefreshLoading, batchExportLoading,
        setKeyword, setPlatformFilter, setModalOpen,
        setEditModalOpen, setEditingAccount, setCookieModalOpen, setCookieAccount,
        setSelectedIds, setBatchGroupOpen, setTargetGroupId,
        fetchData, handleHealthCheck, handleSync, handleSyncAll,
        handleEdit, handleCookieUpdate, handleDelete,
        handleBindCookie, handleBindOAuth, handleUnbind,
        toggleSelect, openBatchGroupModal, submitBatchGroup,
        handleBatchStatus, handleBatchRefresh, handleBatchExport,
    };
};
