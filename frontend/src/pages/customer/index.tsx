import React, { Suspense, useMemo } from 'react';
import { Tabs, Spin, Card } from 'antd';
import { useSearchParams } from 'react-router-dom';
import Icon, { type IconName } from '@/components/Icon';
import SkeletonList from '@/components/SkeletonList';

/**
 * 客户中心统一页面（5合1 Tab 切换）
 *
 * 设计意图：
 *   - 将原本分散的 5 个客户相关页面聚合到一个统一入口
 *   - 通过 URL Query 参数 `stage` 同步当前激活的 Tab，支持深链直达
 *   - 各 Tab 内容采用 React.lazy 懒加载，避免首屏体积过大
 *
 * Tab 列表：
 *   1. lead-pool      线索池          原 /customer/lead-engine
 *   2. lead-scoring   线索评分        新增（聚焦评分维度分析）
 *   3. ai-acquisition AI 获客         原 /customer/lead-engine 的采集功能
 *   4. ai-service     智能客服        原 /customer/customer-service
 *   5. followup       客户跟进        原 /customer/customer-followup
 *
 * URL 同步：
 *   /customer?stage=lead-pool      → 线索池
 *   /customer?stage=lead-scoring   → 线索评分
 *   /customer?stage=ai-acquisition → AI 获客
 *   /customer?stage=ai-service     → 智能客服
 *   /customer?stage=followup       → 客户跟进
 *
 * 设计规范合规：
 *   - 第二章 2.1：浅色基底，无纯白
 *   - 第三章 3.1：反模板化，Tab 顶部 + 内容区
 *   - 第六章 6.2：Tab 切换使用 Spring 动效
 *   - 文件 ≤300 行（编排层，业务在子页面）
 *
 * 信息时效：截至 2026-07-18
 */

// 懒加载子页面，避免首屏体积过大
const LeadEnginePage = React.lazy(() => import('@/pages/lead-engine'));
const CustomerFollowupPage = React.lazy(() => import('@/pages/customer-followup'));
const CustomerServicePage = React.lazy(() => import('@/pages/customer-service'));

/** 线索评分子视图（聚焦四维评分 + 漏斗分析） */
const LeadScoringPanel = React.lazy(() => import('./components/LeadScoringPanel'));

/** AI 获客子视图（聚焦线索采集入口） */
const AiAcquisitionPanel = React.lazy(() => import('./components/AiAcquisitionPanel'));

/** Tab 配置：value 与 URL `stage` 参数对齐 */
interface CustomerTab {
    key: string;
    label: string;
    /** 图标名称：必须是 Icon 组件 iconMap 中已注册的合法值 */
    icon: IconName;
    description: string;
    component: React.LazyExoticComponent<React.FC>;
}

const TABS: CustomerTab[] = [
    {
        key: 'lead-pool',
        label: '线索池',
        icon: 'Database',
        description: '全渠道线索汇总池',
        component: LeadEnginePage,
    },
    {
        key: 'lead-scoring',
        label: '线索评分',
        icon: 'Activity',
        description: 'AI 四维评分 + A/B/C/D 分级 + 转化漏斗',
        component: LeadScoringPanel,
    },
    {
        key: 'ai-acquisition',
        label: 'AI 获客',
        icon: 'Target',
        description: '多平台线索采集 + 自动分配',
        component: AiAcquisitionPanel,
    },
    {
        key: 'ai-service',
        label: '智能客服',
        icon: 'MessageSquare',
        description: '多平台消息聚合 + AI 自动回复',
        component: CustomerServicePage,
    },
    {
        key: 'followup',
        label: '客户跟进',
        icon: 'Users',
        description: '跟进任务 + 沟通记录 + 转化追踪',
        component: CustomerFollowupPage,
    },
];

/** 默认 Tab：线索池 */
const DEFAULT_STAGE = 'lead-pool';

/** Tab 加载占位符 */
const TabLoading: React.FC = () => (
    <div style={{ padding: 24 }}>
        <SkeletonList rows={6} />
    </div>
);

/**
 * 客户中心统一页面
 */
const CustomerCenterPage: React.FC = () => {
    const [searchParams, setSearchParams] = useSearchParams();

    // 从 URL 读取 stage 参数，缺失时使用默认值
    const activeStage = searchParams.get('stage') || DEFAULT_STAGE;

    // 校验 stage 是否合法，非法值回退到默认
    const validStage = useMemo(() => {
        return TABS.some((tab) => tab.key === activeStage) ? activeStage : DEFAULT_STAGE;
    }, [activeStage]);

    /** Tab 切换：同步到 URL */
    const handleTabChange = (key: string): void => {
        setSearchParams({ stage: key }, { replace: true });
    };

    return (
        <div
            className="page-container"
            style={{
                // 第二章 2.1：浅色基底，米白色调
                background: '#FAF9F7',
                minHeight: 'calc(100vh - 64px)',
                padding: '16px 24px',
            }}
        >
            <Card
                variant="borderless"
                style={{
                    borderRadius: 16,
                    // 透明背景 + 微弱阴影模拟"浮起"质感
                    background: 'rgba(255,255,255,0.65)',
                    backdropFilter: 'blur(8px)',
                    boxShadow: '0 2px 12px rgba(26,26,30,0.05)',
                }}
                styles={{ body: { padding: '12px 20px' } }}
            >
                <Tabs
                    activeKey={validStage}
                    onChange={handleTabChange}
                    size="large"
                    // Tab 切换使用 Spring 物理动效（cubic-bezier 模拟）
                    tabBarStyle={{
                        marginBottom: 16,
                        borderBottom: '1px solid rgba(26,26,30,0.06)',
                    }}
                    items={TABS.map((tab) => ({
                        key: tab.key,
                        label: (
                            <span
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 6,
                                    transition: 'color 240ms cubic-bezier(0.34, 1.56, 0.64, 1)',
                                }}
                            >
                                <Icon name={tab.icon} size={14} />
                                <span>{tab.label}</span>
                            </span>
                        ),
                        children: (
                            <Suspense fallback={<TabLoading />}>
                                <ActiveComponentWrapped
                                    component={tab.component}
                                    isActive={tab.key === validStage}
                                />
                            </Suspense>
                        ),
                    }))}
                />
            </Card>
        </div>
    );
};

/**
 * 包装器：根据 Tab 激活状态决定是否渲染子组件
 * 设计意图：避免非激活 Tab 的子页面在后台执行 API 调用与定时器
 */
const ActiveComponentWrapped: React.FC<{
    component: React.LazyExoticComponent<React.FC>;
    isActive: boolean;
}> = ({ component: Component, isActive }) => {
    if (!isActive) {
        return <div style={{ height: 200, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Spin tip="切换中..." />
        </div>;
    }
    return <Component />;
};

export default CustomerCenterPage;
