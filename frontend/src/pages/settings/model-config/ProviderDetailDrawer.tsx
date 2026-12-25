import React, { useMemo, useState } from 'react';
import { Drawer, Tabs, Empty, Select } from 'antd';
import {
    KeyOutlined,
    ApartmentOutlined,
    ExperimentOutlined,
} from '@ant-design/icons';
import ApiKeyManager from './ApiKeyManager';
import FailoverConfig from './FailoverConfig';
import TestPlayground from './TestPlayground';
import type { Provider } from '@/services/model-config';

/**
 * Provider 详情 Drawer
 *
 * 内嵌 5 个 Tab：
 * - API Key 管理
 * - 故障切换（备份链 + 触发条件 + 切换日志）
 * - 测试场（单模型 / 多模型对比，不占用配额）
 *
 * 当 Provider 有多个模型时，顶部提供模型选择器
 */

interface ProviderDetailDrawerProps {
    provider: Provider | null;
    open: boolean;
    onClose: () => void;
    /** 全局可用模型 id 列表（供故障切换备份链选择） */
    allModelIds: string[];
}

const TAB_ICONS: Record<string, React.ReactNode> = {
    keys: React.createElement(KeyOutlined),
    failover: React.createElement(ApartmentOutlined),
    playground: React.createElement(ExperimentOutlined),
};

const ProviderDetailDrawer: React.FC<ProviderDetailDrawerProps> = ({
    provider,
    open,
    onClose,
    allModelIds,
}) => {
    const [modelId, setModelId] = useState<string | undefined>(undefined);
    const [tab, setTab] = useState('keys');

    // provider 切换时重置 modelId
    React.useEffect(() => {
        if (provider) {
            setModelId(provider.models[0]?.id);
            setTab('keys');
        }
    }, [provider]);

    const providerModelIds = useMemo(
        () => provider?.models.map((m) => m.id) ?? [],
        [provider],
    );

    const tabs = useMemo(() => {
        if (!provider) return [];
        const noModel = <Empty description="该 Provider 暂无模型" />;
        return [
            {
                key: 'keys',
                label: <span>{TAB_ICONS.keys} API Key</span>,
                children: <ApiKeyManager providerId={provider.id} />,
            },
            {
                key: 'failover',
                label: <span>{TAB_ICONS.failover} 故障切换</span>,
                children: modelId ? (
                    <FailoverConfig modelId={modelId} availableModelIds={allModelIds} />
                ) : (
                    noModel
                ),
            },
            {
                key: 'playground',
                label: <span>{TAB_ICONS.playground} 测试场</span>,
                children: <TestPlayground modelIds={providerModelIds} />,
            },
        ];
    }, [provider, modelId, allModelIds, providerModelIds]);

    return (
        <Drawer
            title={provider ? `${provider.name} · 配置详情` : '配置详情'}
            open={open}
            onClose={onClose}
            width={560}
            destroyOnClose
        >
            {provider && (
                <>
                    {provider.models.length > 1 && (
                        <div style={{ marginBottom: 16 }}>
                            <span style={{ fontSize: 12, color: '#8E8D89', marginRight: 8 }}>
                                选择模型
                            </span>
                            <Select
                                size="small"
                                value={modelId}
                                onChange={setModelId}
                                style={{ minWidth: 180 }}
                                options={provider.models.map((m) => ({
                                    label: m.name,
                                    value: m.id,
                                }))}
                            />
                        </div>
                    )}
                    <Tabs activeKey={tab} onChange={setTab} items={tabs} size="small" />
                </>
            )}
        </Drawer>
    );
};

export default ProviderDetailDrawer;
