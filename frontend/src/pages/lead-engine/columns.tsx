import React from 'react';
import { Space, Tag, Tooltip, Button, Popconfirm } from 'antd';
import {
  ThunderboltOutlined, UserSwitchOutlined, EyeOutlined,
} from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import type { Lead, LeadStatus } from '@/types/leads';
import {
  platformLabels, sourceTypeLabels, statusColors, statusLabels,
  intentColorMap, intentLabelMap,
} from './constants';

interface BuildColumnsOptions {
  scoringIds: Set<string>;
  assigningIds: Set<string>;
  onShowDetail: (id: string) => void;
  onScore: (id: string) => void;
  onAutoAssign: (id: string) => void;
}

/**
 * 构建线索表格列定义。
 * 设计意图：列定义包含渲染函数与回调依赖，通过工厂函数注入交互回调，
 * 使列定义与主页状态解耦，便于单独维护。
 */
export const buildLeadColumns = (opts: BuildColumnsOptions): ColumnsType<Lead> => {
  const { scoringIds, assigningIds, onShowDetail, onScore, onAutoAssign } = opts;
  return [
    {
      title: '线索内容',
      dataIndex: 'content',
      key: 'content',
      ellipsis: true,
      render: (text: string, record: Lead) => (
        <Space size={4} direction="vertical" style={{ width: '100%' }}>
          <span style={{ fontSize: 13 }}>{text}</span>
          <Space size={4} wrap>
            <Tag color={platformLabels[record.platform] ? 'blue' : 'default'} style={{ fontSize: 11 }}>
              {platformLabels[record.platform] || record.platform}
            </Tag>
            {record.sourceType && (
              <Tag style={{ fontSize: 11 }}>{sourceTypeLabels[record.sourceType] || record.sourceType}</Tag>
            )}
          </Space>
        </Space>
      ),
    },
    {
      title: '评分',
      dataIndex: 'score',
      key: 'score',
      width: 90,
      sorter: (a: Lead, b: Lead) => a.score - b.score,
      render: (score: number) => (
        <Tag color={score >= 70 ? 'green' : score >= 40 ? 'orange' : 'red'}>{score}</Tag>
      ),
    },
    {
      title: '意图',
      dataIndex: 'intent',
      key: 'intent',
      width: 80,
      render: (intent: string) => (
        <Tag color={intentColorMap[intent] || 'default'}>{intentLabelMap[intent] || intent}</Tag>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 90,
      render: (status: LeadStatus) => <Tag color={statusColors[status]}>{statusLabels[status]}</Tag>,
    },
    {
      title: '分配给',
      dataIndex: 'assignedTo',
      key: 'assignedTo',
      width: 100,
      ellipsis: true,
      render: (assignedTo?: string) => assignedTo || <Tag>未分配</Tag>,
    },
    {
      title: '操作',
      key: 'action',
      width: 200,
      fixed: 'right' as const,
      render: (_: unknown, record: Lead) => (
        <Space size={4}>
          <Tooltip title="查看详情">
            <Button size="small" icon={<EyeOutlined />} onClick={() => onShowDetail(record.id)} />
          </Tooltip>
          <Tooltip title="AI 多维评分">
            <Button
              size="small"
              icon={<ThunderboltOutlined />}
              loading={scoringIds.has(record.id)}
              onClick={() => onScore(record.id)}
            />
          </Tooltip>
          <Popconfirm
            title="自动分配"
            description="将此线索自动分配给最合适的销售人员？"
            onConfirm={() => onAutoAssign(record.id)}
            okText="确认"
            cancelText="取消"
          >
            <Tooltip title="自动分配">
              <Button
                size="small"
                icon={<UserSwitchOutlined />}
                loading={assigningIds.has(record.id)}
              />
            </Tooltip>
          </Popconfirm>
        </Space>
      ),
    },
  ];
};
