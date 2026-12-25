import React from 'react';
import { Tag, Tooltip, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { DataTrackingRecord } from '@/types/dashboard';
import {
  platformLabels,
  sourceTagMap,
  UNKNOWN_SOURCE_TAG,
  formatNumber,
} from './trackingRecordsUtils';

const { Text } = Typography;

/**
 * 追踪记录明细表格列定义（Task 7.3）
 *
 * 设计意图：将列定义从 TrackingRecordsPanel 抽离，
 *   1. 让面板组件聚焦数据拉取与布局；
 *   2. 列渲染逻辑（标题截断、来源标签、数字格式化）独立维护。
 */
export const buildTrackingColumns = (): ColumnsType<DataTrackingRecord> => [
  {
    title: '内容标题',
    dataIndex: 'contentTitle',
    key: 'contentTitle',
    ellipsis: true,
    width: 200,
    render: (text: string | null, record: DataTrackingRecord) => (
      <Tooltip title={text || '无标题'}>
        <Text ellipsis style={{ maxWidth: 180 }}>
          {text || `内容 ${record.contentId.slice(0, 8)}`}
        </Text>
      </Tooltip>
    ),
  },
  {
    title: '平台',
    dataIndex: 'platform',
    key: 'platform',
    width: 90,
    render: (platform: string) => <Tag>{platformLabels[platform] || platform}</Tag>,
  },
  {
    title: '账号',
    dataIndex: 'accountName',
    key: 'accountName',
    width: 120,
    ellipsis: true,
    render: (name: string | null) => name || <Text type="secondary">-</Text>,
  },
  {
    title: '播放',
    dataIndex: ['metrics', 'plays'],
    key: 'plays',
    width: 80,
    align: 'right',
    render: (v: number) => formatNumber(v),
  },
  {
    title: '点赞',
    dataIndex: ['metrics', 'likes'],
    key: 'likes',
    width: 80,
    align: 'right',
    render: (v: number) => formatNumber(v),
  },
  {
    title: '评论',
    dataIndex: ['metrics', 'comments'],
    key: 'comments',
    width: 80,
    align: 'right',
    render: (v: number) => formatNumber(v),
  },
  {
    title: '转发',
    dataIndex: ['metrics', 'shares'],
    key: 'shares',
    width: 80,
    align: 'right',
    render: (v: number) => formatNumber(v),
  },
  {
    title: '来源',
    dataIndex: 'source',
    key: 'source',
    width: 90,
    render: (source: DataTrackingRecord['source']) => {
      const cfg = sourceTagMap[source] ?? UNKNOWN_SOURCE_TAG;
      return <Tag color={cfg.color}>{cfg.label}</Tag>;
    },
  },
];
