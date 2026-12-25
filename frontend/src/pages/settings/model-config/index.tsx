import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { App, Button, Tabs } from 'antd';
import {
    ReloadOutlined,
    PlusOutlined,
} from '@ant-design/icons';
import ProviderDetailDrawer from './ProviderDetailDrawer';
import ProviderCreateModal from './ProviderCreateModal';
import { buildTabItems } from './tabItemsBuilder';
import {
    listProviders,
    toggleProvider,
    deleteProvider,
    type Provider,
} from '@/services/model-config';
import './styles.less';

/**
 * 模型配置中心主页面
 *
 * 布局（依据《界面设计规范.md》）：
 * - 顶部标题区：非对称构图（规范 3.2），左侧大标题 + 右侧描述与操作
 * - Tab 布局：7 个 Tab 平铺所有能力，渐进式浏览（规范第八章）
 * - 无边框设计（规范 7.1）：边界通过留白与背景色差异定义
 * - Spring 物理动画（规范 6.2）：cubic-bezier(0.22, 1, 0.36, 1)
 *
 * 架构说明：
 * - Tab 项配置抽离到 tabItemsBuilder.tsx
 * - 主文件聚焦状态管理与布局组合
 *
 * 信息时效：截至 2026-07-15
 */
const ModelConfigPage: React.FC = () => {
    const { message, modal } = App.useApp();
    const [providers, setProviders] = useState<Provider[]>([]);
    const [loading, setLoading] = useState(false);
    const [drawerProvider, setDrawerProvider] = useState<Provider | null>(null);
    const [createModalOpen, setCreateModalOpen] = useState(false);
    const [activeTab, setActiveTab] = useState('providers');
    const [failoverModelId, setFailoverModelId] = useState<string | undefined>(undefined);

    /** 拉取 Provider 列表 */
    const fetchProviders = useCallback(async () => {
        setLoading(true);
        try {
            const res = await listProviders();
            setProviders(res.data || []);
        } catch {
            setProviders([]);
            message.error('获取 Provider 列表失败，请稍后重试');
        } finally {
            setLoading(false);
        }
    }, [message]);

    useEffect(() => {
        fetchProviders();
    }, [fetchProviders]);

    /** 所有模型 id 列表（供配额 / 日志 / 故障切换 / 测试场使用） */
    const allModelIds = useMemo(
        () => providers.flatMap((p) => p.models.map((m) => m.id)),
        [providers],
    );

    /** 模型选项（含 Provider 名，便于辨识） */
    const modelOptions = useMemo(
        () =>
            providers.flatMap((p) =>
                p.models.map((m) => ({
                    label: `${p.name} / ${m.name}`,
                    value: m.id,
                })),
            ),
        [providers],
    );

    /** 默认故障切换模型：首次加载后自动选中第一个 */
    useEffect(() => {
        if (!failoverModelId && allModelIds.length > 0) {
            setFailoverModelId(allModelIds[0]);
        }
    }, [allModelIds, failoverModelId]);

    const patchProvider = (id: string, patch: Partial<Provider>) => {
        setProviders((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
    };

    const handleToggle = async (provider: Provider, enabled: boolean) => {
        try {
            await toggleProvider(provider.id, enabled);
            patchProvider(provider.id, { isEnabled: enabled });
        } catch {
            message.error(`切换 ${provider.name} 状态失败`);
        }
    };

    const handleDelete = (provider: Provider) => {
        modal.confirm({
            title: `确认删除 ${provider.name}？`,
            content: '删除后无法恢复，关联的 API Key 与配置将一并清除。',
            okText: '删除',
            cancelText: '取消',
            okButtonProps: { danger: true },
            onOk: async () => {
                try {
                    await deleteProvider(provider.id);
                    setProviders((prev) => prev.filter((p) => p.id !== provider.id));
                    message.success('已删除');
                } catch {
                    message.error('删除失败，请稍后重试');
                }
            },
        });
    };

    const handleCreateSuccess = (provider: Provider) => {
        setProviders((prev) => [...prev, provider]);
    };

    const openDrawer = (provider: Provider) => setDrawerProvider(provider);

    /** Tab 项配置（抽离至 tabItemsBuilder.tsx） */
    const tabItems = useMemo(
        () =>
            buildTabItems({
                providers,
                loading,
                allModelIds,
                modelOptions,
                failoverModelId,
                setFailoverModelId,
                openDrawer,
                handleToggle,
                handleDelete,
            }),
        [providers, loading, allModelIds, modelOptions, failoverModelId],
    );

    return (
        <div className="mc-page">
            {/* 顶部标题区：非对称（左侧大标题 + 右侧描述 + 操作） */}
            <header className="mc-header">
                <div>
                    <h1 className="mc-header__title">模型配置中心</h1>
                    <p className="mc-header__desc" style={{ textAlign: 'left', marginTop: 8 }}>
                        统一管理 AI Provider、API Key、路由策略、故障切换、成本看板与配额。
                    </p>
                </div>
                <div className="mc-header__actions">
                    <Button
                        icon={React.createElement(ReloadOutlined)}
                        onClick={fetchProviders}
                        loading={loading}
                    >
                        刷新
                    </Button>
                    <Button
                        type="primary"
                        icon={React.createElement(PlusOutlined)}
                        onClick={() => setCreateModalOpen(true)}
                    >
                        新增 Provider
                    </Button>
                </div>
            </header>

            <Tabs
                activeKey={activeTab}
                onChange={setActiveTab}
                items={tabItems}
                className="mc-tabs"
                size="large"
            />

            <ProviderCreateModal
                open={createModalOpen}
                onClose={() => setCreateModalOpen(false)}
                onSuccess={handleCreateSuccess}
            />

            <ProviderDetailDrawer
                provider={drawerProvider}
                open={!!drawerProvider}
                onClose={() => setDrawerProvider(null)}
                allModelIds={allModelIds}
            />
        </div>
    );
};

export default ModelConfigPage;
