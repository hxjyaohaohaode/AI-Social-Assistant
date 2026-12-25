import React from 'react';
import { Spin, Empty, Select, Space } from 'antd';
import type { TabsProps } from 'antd';
import {
    ThunderboltOutlined,
    ApartmentOutlined,
    SlidersOutlined,
    HistoryOutlined,
    LineChartOutlined,
    ExperimentOutlined,
    GlobalOutlined,
} from '@ant-design/icons';
import ProviderCard from './ProviderCard';
import RouteStrategy from './RouteStrategy';
import CostDashboard from './CostDashboard';
import QuotaManager from './QuotaManager';
import CallLogs from './CallLogs';
import FailoverConfig from './FailoverConfig';
import TestPlayground from './TestPlayground';
import type { Provider } from '@/services/model-config';

/**
 * Tab 项配置构建器（从 index.tsx 抽离）
 *
 * 设计意图：
 * - 7 个 Tab 平铺所有能力，渐进式浏览（规范第八章）
 * - 每个 Tab 的图标 + 内容在此集中配置
 * - 主文件聚焦状态管理，Tab 配置独立维护
 *
 * Tab 列表：
 *   1. Providers - 供应商管理（含新增表单）
 *   2. Routing - 路由策略（拖拽配置 + 优先级）
 *   3. Quotas - 配额限制（月度配额 + 超额策略）
 *   4. Cost - 成本看板（多维度图表）
 *   5. Logs - 调用日志（筛选 + 分页）
 *   6. Failover - 故障切换（备份链 + 触发条件 + 日志）
 *   7. Playground - 测试场（不占配额）
 */
export interface BuildTabItemsParams {
    providers: Provider[];
    loading: boolean;
    allModelIds: string[];
    modelOptions: { label: string; value: string }[];
    failoverModelId: string | undefined;
    setFailoverModelId: (id: string) => void;
    openDrawer: (p: Provider) => void;
    handleToggle: (p: Provider, enabled: boolean) => void;
    handleDelete: (p: Provider) => void;
}

/** 渲染 Tab 图标 + 文案 */
const renderTabLabel = (IconComp: React.ComponentType, text: string): React.ReactNode => (
    <span>
        {React.createElement(IconComp)}
        <span style={{ marginLeft: 6 }}>{text}</span>
    </span>
);

/** 构建 Tabs items 配置 */
export function buildTabItems(params: BuildTabItemsParams): TabsProps['items'] {
    const {
        providers, loading, allModelIds, modelOptions,
        failoverModelId, setFailoverModelId,
        openDrawer, handleToggle, handleDelete,
    } = params;

    return [
        {
            key: 'providers',
            label: renderTabLabel(ThunderboltOutlined, 'Providers'),
            children: (
                <Spin spinning={loading && providers.length === 0}>
                    {providers.length === 0 && !loading ? (
                        <Empty
                            description="暂无 Provider，点击右上角「新增 Provider」创建"
                            style={{ padding: '48px 0' }}
                        />
                    ) : (
                        <div className="mc-providers">
                            {providers.map((p) => (
                                <ProviderCard
                                    key={p.id}
                                    provider={p}
                                    onEdit={openDrawer}
                                    onTest={openDrawer}
                                    onToggle={handleToggle}
                                    onDelete={handleDelete}
                                />
                            ))}
                        </div>
                    )}
                </Spin>
            ),
        },
        {
            key: 'routing',
            label: renderTabLabel(ApartmentOutlined, '路由策略'),
            children: <RouteStrategy providers={providers} />,
        },
        {
            key: 'quotas',
            label: renderTabLabel(SlidersOutlined, '配额限制'),
            children: <QuotaManager modelIds={allModelIds} />,
        },
        {
            key: 'cost',
            label: renderTabLabel(LineChartOutlined, '成本看板'),
            children: <CostDashboard />,
        },
        {
            key: 'logs',
            label: renderTabLabel(HistoryOutlined, '调用日志'),
            children: <CallLogs modelIds={allModelIds} />,
        },
        {
            key: 'failover',
            label: renderTabLabel(GlobalOutlined, '故障切换'),
            children: (
                <div>
                    {allModelIds.length === 0 ? (
                        <Empty description="暂无可用模型，请先添加 Provider" />
                    ) : (
                        <>
                            <Space style={{ marginBottom: 16 }}>
                                <span style={{ fontSize: 13, color: 'var(--color-text-secondary, #6b6a66)' }}>
                                    选择模型：
                                </span>
                                <Select
                                    style={{ minWidth: 240 }}
                                    value={failoverModelId}
                                    onChange={setFailoverModelId}
                                    options={modelOptions}
                                    showSearch
                                    optionFilterProp="label"
                                />
                            </Space>
                            {failoverModelId && (
                                <FailoverConfig
                                    modelId={failoverModelId}
                                    availableModelIds={allModelIds.filter(
                                        (id) => id !== failoverModelId,
                                    )}
                                />
                            )}
                        </>
                    )}
                </div>
            ),
        },
        {
            key: 'playground',
            label: renderTabLabel(ExperimentOutlined, '测试场'),
            children: (
                <div>
                    {allModelIds.length === 0 ? (
                        <Empty description="暂无可用模型，请先添加 Provider" />
                    ) : (
                        <TestPlayground modelIds={allModelIds} />
                    )}
                </div>
            ),
        },
    ];
}
