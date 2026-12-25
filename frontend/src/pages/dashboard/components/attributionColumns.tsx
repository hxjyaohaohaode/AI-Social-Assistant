import React from 'react';
import { Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';

const { Text } = Typography;

/**
 * 归因 Top 表现内容表格列定义（Task 17.1）
 *
 * 设计意图：将列定义从 AttributionPanel 抽离，
 *   1. 让面板组件聚焦布局与数据拉取；
 *   2. 列定义中的排名徽章样式独立维护，便于复用与调整。
 */

/** Top 表现内容条目（与 AttributionSummaryData.topPerformingContent 元素类型一致） */
export interface AttributionTopItem {
    contentId: string;
    title: string;
    impressions: number;
    clicks: number;
    conversions: number;
    roi: number;
}

/** Top 3 排名徽章配色（功能色，非纯硬色） */
const RANK_BADGE_COLORS = ['#C73E3E', '#8B6210', '#3D7A6E'];

/** 构建归因表格列定义 */
export const buildAttributionColumns = (): ColumnsType<AttributionTopItem> => [
    {
        title: '排名',
        key: 'rank',
        width: 60,
        render: (_, __, idx) => {
            const rank = idx + 1;
            const isTop3 = rank <= 3;
            const color = isTop3 ? RANK_BADGE_COLORS[rank - 1] : 'var(--text-secondary, #6B6A66)';
            return (
                <span
                    style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: 24,
                        height: 24,
                        borderRadius: '50%',
                        background: isTop3 ? color : 'var(--card-bg, #F5F3EF)',
                        color: isTop3 ? '#FAF9F7' : color,
                        fontSize: 12,
                        fontWeight: 600,
                    }}
                >
                    {rank}
                </span>
            );
        },
    },
    {
        title: '内容标题',
        dataIndex: 'title',
        key: 'title',
        ellipsis: true,
        render: (title: string, record: AttributionTopItem) => (
            <Text strong>{title || `内容 ${record.contentId.slice(0, 8)}`}</Text>
        ),
    },
    {
        title: '曝光',
        dataIndex: 'impressions',
        key: 'impressions',
        width: 100,
        align: 'right',
        render: (v: number) => v.toLocaleString(),
    },
    {
        title: '点击',
        dataIndex: 'clicks',
        key: 'clicks',
        width: 90,
        align: 'right',
        render: (v: number) => v.toLocaleString(),
    },
    {
        title: '转化',
        dataIndex: 'conversions',
        key: 'conversions',
        width: 90,
        align: 'right',
        render: (v: number) => v.toLocaleString(),
    },
    {
        title: 'ROI',
        dataIndex: 'roi',
        key: 'roi',
        width: 100,
        align: 'right',
        sorter: (a, b) => a.roi - b.roi,
        defaultSortOrder: 'descend',
        render: (val: number) => (
            <Tag color={val >= 1 ? 'green' : 'red'}>{val.toFixed(2)}:1</Tag>
        ),
    },
];
