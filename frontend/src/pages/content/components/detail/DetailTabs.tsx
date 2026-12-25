/**
 * DetailTabs —— 内容详情页 8-Tab 导航与内容区
 *
 * 设计意图：
 *   - 左侧 sticky 导航：8 个 Tab 项（图标 + 标签 + 数字徽章），点击切换
 *   - 右侧内容区：根据 activeKey 渲染对应 Panel
 *   - 双重用途：左导航条 + 右内容区共用一个组件，通过 renderContent prop 区分渲染模式
 *
 * 8 个 Tab：
 *   1. info 基本信息    info-panel
 *   2. publish 发布记录 publish-panel（含状态徽章）
 *   3. stats 数据回流   stats-panel（聚合多平台数据）
 *   4. ai-history AI生成历史 ai-history-panel
 *   5. topics 关联选题  topics-panel
 *   6. assets 关联素材  assets-panel（缩略图网格）
 *   7. reviews 审核记录  reviews-panel（三级审核流转）
 *   8. versions 版本历史 versions-panel（含 diff 入口）
 *
 * Panel 实现见 DetailPanels.tsx；常量见 constants.ts。
 */
import React from 'react';
import { Tag, Space } from 'antd';
import {
    InfoCircleOutlined, CloudUploadOutlined, BarChartOutlined, RobotOutlined,
    BulbOutlined, PictureOutlined, AuditOutlined, HistoryOutlined,
} from '@ant-design/icons';
import type { ContentAggregatedDetail } from '@/services/content';
import {
    InfoPanel, PublishRecordsPanel, StatsPanel, AIHistoryPanel,
    TopicsPanel, AssetsPanel, ReviewsPanel, VersionsPanel,
} from './DetailPanels';

export interface DetailTabsProps {
    activeKey: string;
    onChange: (key: string) => void;
    detail: ContentAggregatedDetail;
    contentId?: string;
    onCompareVersions?: (from: number, to: number) => void;
    /** true = 渲染右侧内容区；false/undefined = 渲染左侧导航 */
    renderContent?: boolean;
}

interface TabItem {
    key: string;
    label: string;
    icon: React.ReactNode;
    badge?: number;
}

const TAB_KEYS: Array<{ key: string; label: string; icon: string; badgeKey?: keyof ContentAggregatedDetail }> = [
    { key: 'info', label: '基本信息', icon: 'info' },
    { key: 'publish', label: '发布记录', icon: 'publish', badgeKey: 'publishRecords' },
    { key: 'stats', label: '数据回流', icon: 'stats', badgeKey: 'stats' },
    { key: 'ai-history', label: 'AI 生成历史', icon: 'ai', badgeKey: 'aiGenerationHistory' },
    { key: 'topics', label: '关联选题', icon: 'topics', badgeKey: 'relatedTopics' },
    { key: 'assets', label: '关联素材', icon: 'assets', badgeKey: 'relatedAssets' },
    { key: 'reviews', label: '审核记录', icon: 'reviews', badgeKey: 'reviewRecords' },
    { key: 'versions', label: '版本历史', icon: 'versions', badgeKey: 'versions' },
];

const ICON_MAP: Record<string, React.ReactNode> = {
    info: <InfoCircleOutlined />,
    publish: <CloudUploadOutlined />,
    stats: <BarChartOutlined />,
    ai: <RobotOutlined />,
    topics: <BulbOutlined />,
    assets: <PictureOutlined />,
    reviews: <AuditOutlined />,
    versions: <HistoryOutlined />,
};

const DetailTabs: React.FC<DetailTabsProps> = ({
    activeKey, onChange, detail, onCompareVersions, renderContent,
}) => {
    const items: TabItem[] = TAB_KEYS.map((t) => ({
        key: t.key,
        label: t.label,
        icon: ICON_MAP[t.icon],
        badge: t.badgeKey ? (detail[t.badgeKey] as unknown[] | undefined)?.length : undefined,
    }));

    // 左侧导航渲染
    if (!renderContent) {
        return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {items.map((item) => {
                    const active = item.key === activeKey;
                    return (
                        <button
                            key={item.key}
                            type="button"
                            onClick={() => onChange(item.key)}
                            style={{
                                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                padding: '10px 12px', border: 'none', cursor: 'pointer',
                                background: active ? 'rgba(74, 111, 165, 0.08)' : 'transparent',
                                color: active ? '#4A6FA5' : 'var(--text-secondary, #6B6A66)',
                                borderLeft: active ? '3px solid #4A6FA5' : '3px solid transparent',
                                borderRadius: 6, transition: 'all 0.2s var(--spring-medium, cubic-bezier(0.34,1.56,0.64,1))',
                                fontSize: 13, textAlign: 'left',
                            }}
                        >
                            <Space size={8}>
                                {item.icon}
                                <span>{item.label}</span>
                            </Space>
                            {item.badge !== undefined && item.badge > 0 && (
                                <Tag style={{ margin: 0, fontSize: 11, background: 'rgba(74, 111, 165, 0.12)', color: '#4A6FA5', border: 'none' }}>
                                    {item.badge}
                                </Tag>
                            )}
                        </button>
                    );
                })}
            </div>
        );
    }

    // 右侧内容区渲染
    const renderPanel = () => {
        switch (activeKey) {
            case 'info': return <InfoPanel detail={detail} />;
            case 'publish': return <PublishRecordsPanel detail={detail} />;
            case 'stats': return <StatsPanel detail={detail} />;
            case 'ai-history': return <AIHistoryPanel detail={detail} />;
            case 'topics': return <TopicsPanel detail={detail} />;
            case 'assets': return <AssetsPanel detail={detail} />;
            case 'reviews': return <ReviewsPanel detail={detail} />;
            case 'versions': return <VersionsPanel detail={detail} onCompareVersions={onCompareVersions} />;
            default: return <InfoPanel detail={detail} />;
        }
    };

    return <div style={{ minHeight: 400 }}>{renderPanel()}</div>;
};

    export default DetailTabs;
