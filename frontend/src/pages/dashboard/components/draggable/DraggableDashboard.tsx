/**
 * DraggableDashboard — 可拖拽自定义数据看板（任务2.2 主组件）
 *
 * 功能：
 *   - 基于 react-grid-layout 实现拖拽重排 + 调整大小
 *   - 布局持久化到 localStorage（任务2.2 spec）
 *   - "恢复默认布局"按钮
 *   - 5 种卡片类型注册表（任务2.3）
 *   - 30 秒轮询数据刷新（任务2.4，由 useDashboardMetrics 处理）
 *
 * 设计规范：
 *   - 浅色基底 #FAF9F7（规范 2.1）
 *   - 卡片无边框，靠阴影区分（规范 7.1 + 任务2.5）
 *   - Spring 动效（react-grid-layout 内置 CSS 过渡）
 *
 * 信息时效：截至 2026-07-19
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Button, Space, Tooltip, App } from 'antd';
import { WidthProvider, Responsive } from 'react-grid-layout';
import Icon from '@/components/Icon';
import { functional } from '@/theme/tokens';
import { DEFAULT_CARDS, DEFAULT_LAYOUT, DASHBOARD_LAYOUT_STORAGE_KEY, DASHBOARD_LAYOUT_VERSION, mergeLayout } from './defaultLayout';
import type { CardComponentMap, LayoutItem, PersistedLayout } from './types';
import BigNumberCard from './BigNumberCard';
import TrendChartCard from './TrendChartCard';
import ProgressRingCard from './ProgressRingCard';
import RankingListCard from './RankingListCard';
import HeatmapCard from './HeatmapCard';
import { useDashboardMetrics } from '../../hooks/useDashboardMetrics';

// react-grid-layout CSS（必需，提供占位线和 resize 手柄样式）
import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';
// 业务样式（任务2.5：浅色基底 + 无边框 + Spring 动效）
import './draggable-dashboard.less';

/** 卡片组件注册表 — 按 cardType 分发 */
const CARD_COMPONENTS: CardComponentMap = {
    'big-number': BigNumberCard,
    'trend': TrendChartCard,
    'progress-ring': ProgressRingCard,
    'ranking': RankingListCard,
    'heatmap': HeatmapCard,
};

/** 包裹 Responsive 提供自动宽度响应 */
const ResponsiveGridLayout = WidthProvider(Responsive);

/** 列数配置（断点 → 列数） */
const COLS = { lg: 12, md: 10, sm: 6, xs: 4, xxs: 2 };
/** 行高（px） */
const ROW_HEIGHT = 60;

/** 从 localStorage 读取持久化布局 */
function loadPersistedLayout(): LayoutItem[] {
    try {
        const raw = localStorage.getItem(DASHBOARD_LAYOUT_STORAGE_KEY);
        if (!raw) return DEFAULT_LAYOUT;
        const parsed = JSON.parse(raw) as PersistedLayout;
        return mergeLayout(parsed.layout, parsed.version);
    } catch {
        return DEFAULT_LAYOUT;
    }
}

/** 保存布局到 localStorage */
function savePersistedLayout(layout: LayoutItem[]): void {
    const payload: PersistedLayout = {
        version: DASHBOARD_LAYOUT_VERSION,
        layout,
        updatedAt: new Date().toISOString(),
    };
    try {
        localStorage.setItem(DASHBOARD_LAYOUT_STORAGE_KEY, JSON.stringify(payload));
    } catch {
        // localStorage 满或被禁用时静默降级
    }
}

const DraggableDashboard: React.FC = () => {
    const { message } = App.useApp();
    const { cardDataMap, loading, error, refresh } = useDashboardMetrics();
    const [layouts, setLayouts] = useState<LayoutItem[]>(() => loadPersistedLayout());
    const [editMode, setEditMode] = useState(false);

    /** 布局变化时持久化（拖拽/resize 后触发） */
    const handleLayoutChange = useCallback((currentLayout: LayoutItem[]) => {
        setLayouts(currentLayout);
        if (editMode) {
            savePersistedLayout(currentLayout);
        }
    }, [editMode]);

    /** 恢复默认布局 */
    const handleResetLayout = useCallback(() => {
        setLayouts(DEFAULT_LAYOUT);
        savePersistedLayout(DEFAULT_LAYOUT);
        message.success('已恢复默认布局');
    }, [message]);

    /** 切换编辑模式（编辑模式下才可拖拽/resize） */
    const handleToggleEdit = useCallback(() => {
        setEditMode((prev) => !prev);
    }, []);

    // 首次挂载时如果 localStorage 没有数据，写入默认布局
    useEffect(() => {
        const existing = localStorage.getItem(DASHBOARD_LAYOUT_STORAGE_KEY);
        if (!existing) {
            savePersistedLayout(DEFAULT_LAYOUT);
        }
    }, []);

    return (
        <div className="draggable-dashboard">
            {/* 工具栏：标题 + 编辑模式切换 + 恢复默认 */}
            <div className="draggable-dashboard__toolbar">
                <div className="draggable-dashboard__title-row">
                    <h2 className="draggable-dashboard__title">矩阵运营全景</h2>
                    <span className="draggable-dashboard__subtitle">
                        数据每 30 秒自动刷新
                    </span>
                </div>
                <Space size={8}>
                    <Tooltip title={editMode ? '退出编辑' : '编辑布局'}>
                        <Button
                            type={editMode ? 'primary' : 'default'}
                            icon={<Icon name={editMode ? 'Check' : 'Edit'} size={16} />}
                            onClick={handleToggleEdit}
                        >
                            {editMode ? '完成' : '编辑布局'}
                        </Button>
                    </Tooltip>
                    <Tooltip title="恢复默认布局">
                        <Button
                            icon={<Icon name="Refresh" size={16} />}
                            onClick={handleResetLayout}
                            disabled={!editMode}
                        >
                            恢复默认
                        </Button>
                    </Tooltip>
                </Space>
            </div>

            {editMode && (
                <div className="draggable-dashboard__hint">
                    <Icon name="Info" size={14} />
                    <span>拖动卡片标题可重排位置，拖动右下角可调整大小</span>
                </div>
            )}

            {error && !loading && (
                <div
                    className="draggable-dashboard__error"
                    role="alert"
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 12,
                        padding: '12px 16px',
                        marginBottom: 16,
                        background: 'rgba(232, 93, 93, 0.08)',
                        borderRadius: 12,
                        color: functional.errorDeep,
                        fontSize: 13,
                    }}
                >
                    <Icon name="AlertCircle" size={16} />
                    <span>数据加载失败，请检查网络或后端服务后重试</span>
                    <Button
                        size="small"
                        type="primary"
                        ghost
                        icon={<Icon name="Refresh" size={14} />}
                        onClick={() => void refresh()}
                    >
                        重试
                    </Button>
                </div>
            )}

            <ResponsiveGridLayout
                className="draggable-dashboard__grid"
                layouts={{ lg: layouts, md: layouts, sm: layouts, xs: layouts, xxs: layouts }}
                cols={COLS}
                rowHeight={ROW_HEIGHT}
                margin={[16, 16]}
                containerPadding={[0, 0]}
                isDraggable={editMode}
                isResizable={editMode}
                draggableHandle=".draggable-card__drag-handle"
                onLayoutChange={handleLayoutChange}
                compactType="vertical"
                useCSSTransforms
            >
                {DEFAULT_CARDS.map((config) => {
                    const CardComponent = CARD_COMPONENTS[config.cardType];
                    const data = cardDataMap[config.id] ?? null;
                    return (
                        <div
                            key={config.id}
                            className={`draggable-card ${editMode ? 'draggable-card--editing' : ''}`}
                        >
                            {editMode && (
                                <div className="draggable-card__drag-handle" aria-label="拖动重排">
                                    <Icon name="More" size={14} />
                                </div>
                            )}
                            <CardComponent config={config} data={data} loading={loading} />
                        </div>
                    );
                })}
            </ResponsiveGridLayout>
        </div>
    );
};

export default DraggableDashboard;
