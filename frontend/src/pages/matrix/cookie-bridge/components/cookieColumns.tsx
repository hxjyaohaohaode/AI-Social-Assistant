/**
 * Cookie 会话 Tab — 表格列定义工厂。
 *
 * 设计意图：列渲染绑定（查看详情/强刷状态/注销/删除）由 CookiesTab 注入，保持列定义与业务 handler 解耦。
 */
import React from 'react';
import { Badge, Button, Popconfirm, Space, Tag, Tooltip, Typography } from 'antd';
import { DeleteOutlined, EyeOutlined, LogoutOutlined, SyncOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import type { CookiePlatform, CookieRecord, CookieStatus } from '@/services/cookie-bridge';
import { safeDateText } from '@/utils/schema-guard';
import {
  COOKIE_STATUS_COLOR,
  COOKIE_STATUS_LABEL,
  PLATFORM_COLOR,
  PLATFORM_LABEL,
} from '../constants';

const { Text } = Typography;

export interface CookieColumnHandlers {
  onShowDetail: (record: CookieRecord) => void;
  onRefresh: (id: string) => void;
  onLogout: (id: string) => void;
  onDelete: (id: string) => void;
}

export function buildCookieColumns(handlers: CookieColumnHandlers): ColumnsType<CookieRecord> {
  const { onShowDetail, onRefresh, onLogout, onDelete } = handlers;
  return [
    {
      title: '平台',
      dataIndex: 'platform',
      width: 100,
      render: (v: CookiePlatform) => (
        <Tag color={PLATFORM_COLOR[v]}>{PLATFORM_LABEL[v]}</Tag>
      ),
    },
    {
      title: '账号',
      dataIndex: 'accountName',
      width: 180,
      render: (v: string) => <Text strong>{v}</Text>,
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 110,
      render: (v: CookieStatus) => (
        <Badge status={COOKIE_STATUS_COLOR[v] as 'success' | 'error' | 'default' | 'warning'} text={COOKIE_STATUS_LABEL[v]} />
      ),
    },
    {
      title: '登录方式',
      dataIndex: 'loginMethod',
      width: 100,
      render: (v: string) => {
        const label = v === 'qr_code' ? '扫码' : v === 'manual' ? '手动' : '导入';
        return <Tag>{label}</Tag>;
      },
    },
    {
      title: '最近检测',
      dataIndex: 'lastCheckAt',
      width: 160,
      render: (v: string | null) => (v ? safeDateText(v) : '-'),
    },
    {
      title: '过期时间',
      dataIndex: 'expiresAt',
      width: 160,
      render: (v: string | null) => {
        if (!v) return '-';
        const dt = new Date(v);
        const isExpiringSoon = dt.getTime() - Date.now() < 24 * 60 * 60 * 1000;
        return (
          <Tooltip title={dt.toLocaleString('zh-CN')}>
            <Text type={isExpiringSoon ? 'danger' : undefined}>
              {dt.toLocaleString('zh-CN')}
            </Text>
          </Tooltip>
        );
      },
    },
    {
      title: '失败次数',
      dataIndex: 'failCount',
      width: 90,
      render: (v: number) => (v > 0 ? <Tag color="warning">{v}</Tag> : <Text type="secondary">0</Text>),
    },
    {
      title: '操作',
      key: 'actions',
      width: 280,
      fixed: 'right',
      render: (_, record) => (
        <Space size="small">
          <Tooltip title="查看详情">
            <Button
              size="small"
              icon={React.createElement(EyeOutlined)}
              onClick={() => onShowDetail(record)}
            />
          </Tooltip>
          <Tooltip title="强制刷新状态">
            <Button
              size="small"
              icon={React.createElement(SyncOutlined)}
              onClick={() => onRefresh(record.id)}
            />
          </Tooltip>
          <Tooltip title="注销（标记失效）">
            <Popconfirm
              title="确定要注销该 Cookie 吗？"
              description="注销后 Cookie 标记为失效，但记录保留用于审计。"
              onConfirm={() => onLogout(record.id)}
              okText="确认"
              cancelText="取消"
            >
              <Button size="small" icon={React.createElement(LogoutOutlined)} />
            </Popconfirm>
          </Tooltip>
          <Tooltip title="删除记录">
            <Popconfirm
              title="确定要删除该 Cookie 记录吗？"
              description="删除后不可恢复，但事件日志会保留。"
              onConfirm={() => onDelete(record.id)}
              okText="确认"
              cancelText="取消"
              okButtonProps={{ danger: true }}
            >
              <Button size="small" danger icon={React.createElement(DeleteOutlined)} />
            </Popconfirm>
          </Tooltip>
        </Space>
      ),
    },
  ];
}