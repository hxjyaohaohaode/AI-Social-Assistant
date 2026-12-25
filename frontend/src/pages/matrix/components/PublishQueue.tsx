import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Table, Tag, Tooltip, Drawer, Descriptions, Empty, Button, Popconfirm, App, Space } from 'antd';
import { ReloadOutlined, DeleteOutlined } from '@ant-design/icons';
import type { PublishTask } from '@/services/publish';
import { retryPublish, deleteRecord, getPublishRecords } from '@/services/publish';
import { useWebSocketStore } from '@/store/useWebSocketStore';
import PublishResultBadge from './PublishResultBadge';
import dayjs from 'dayjs';

const platformLabels: Record<string, string> = {
  douyin: '抖音',
  xiaohongshu: '小红书',
  wechat_channel: '微信视频号',
};

interface PublishQueueProps {
  records: PublishTask[];
}

/**
 * 发布队列组件（从 publish.tsx 提取的子组件）。
 *
 * 职责：展示发布记录表格 + WebSocket 实时更新 + 详情抽屉。
 * P1-4 修复：添加重试/删除操作列，用户可对失败任务重试或清理历史记录。
 */
const PublishQueue: React.FC<PublishQueueProps> = ({ records }) => {
  const { message } = App.useApp();
  const [localRecords, setLocalRecords] = useState<PublishTask[]>(records);
  const [selectedRecord, setSelectedRecord] = useState<PublishTask | null>(null);
  const [drawerVisible, setDrawerVisible] = useState(false);
  const [retryLoadingId, setRetryLoadingId] = useState<string | null>(null);
  const [deleteLoadingId, setDeleteLoadingId] = useState<string | null>(null);
  const subscribePublishResult = useWebSocketStore((s) => s.subscribePublishResult);
  const isConnected = useWebSocketStore((s) => s.isConnected);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    setLocalRecords(records);
  }, [records]);

  // 降级轮询：WebSocket 断连时每 10 秒拉取一次发布记录，恢复连接后停止
  useEffect(() => {
    if (isConnected) {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      return;
    }
    const poll = async () => {
      try {
        const result = await getPublishRecords({});
        setLocalRecords(result.data?.items ?? []);
      } catch {
        // 静默失败，避免断网期间刷屏告警
      }
    };
    poll();
    pollTimerRef.current = setInterval(poll, 10000);
    return () => {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [isConnected]);

  useEffect(() => {
    const unsubscribe = subscribePublishResult((data) => {
      setLocalRecords((prev) =>
        prev.map((r) =>
          r.id === data.recordId
            ? {
              ...r,
              status: data.status as PublishTask['status'],
              errorMessage: data.errorMessage || r.errorMessage,
            }
            : r,
        ),
      );
      setSelectedRecord((prev) =>
        prev && prev.id === data.recordId
          ? {
            ...prev,
            status: data.status as PublishTask['status'],
            errorMessage: data.errorMessage || prev.errorMessage,
          }
          : prev,
      );
    });
    return unsubscribe;
  }, [subscribePublishResult]);

  const handleRowClick = (record: PublishTask) => {
    setSelectedRecord(record);
    setDrawerVisible(true);
  };

  const handleDrawerClose = () => {
    setDrawerVisible(false);
  };

  /** P1-4 修复：重试失败的发布任务 */
  const handleRetry = useCallback(async (record: PublishTask) => {
    setRetryLoadingId(record.id);
    try {
      await retryPublish(record.id);
      setLocalRecords((prev) =>
        prev.map((r) =>
          r.id === record.id ? { ...r, status: 'queued' as PublishTask['status'], errorMessage: '' } : r,
        ),
      );
      message.success('任务已重新入队，正在重试');
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : '重试失败';
      message.error(errorMsg);
    } finally {
      setRetryLoadingId(null);
    }
  }, [message]);

  /** P1-4 修复：删除发布记录 */
  const handleDelete = useCallback(async (record: PublishTask) => {
    setDeleteLoadingId(record.id);
    try {
      await deleteRecord(record.id);
      setLocalRecords((prev) => prev.filter((r) => r.id !== record.id));
      message.success('记录已删除');
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : '删除失败';
      message.error(errorMsg);
    } finally {
      setDeleteLoadingId(null);
    }
  }, [message]);

  const formatDateTime = (v?: string) => (v ? dayjs(v).format('YYYY-MM-DD HH:mm:ss') : '-');

  const columns = useMemo(() => ([
    { title: '内容标题', dataIndex: 'contentTitle', key: 'contentTitle', ellipsis: true },
    { title: '目标平台', dataIndex: 'platform', key: 'platform', width: 120, render: (p: string) => <Tag>{p}</Tag> },
    { title: '目标账号', dataIndex: 'accountName', key: 'accountName' },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 100,
      render: (status: PublishTask['status'], record: PublishTask) => {
        if (status === 'failed' && record.errorMessage) {
          return (
            <Tooltip title={record.errorMessage}>
              <span><PublishResultBadge status={status} /></span>
            </Tooltip>
          );
        }
        return <PublishResultBadge status={status} />;
      },
    },
    {
      title: '发布时间',
      dataIndex: 'publishedAt',
      key: 'publishedAt',
      width: 130,
      render: (v: string) => v ? dayjs(v).format('MM-DD HH:mm') : '-',
    },
    {
      title: '计划时间',
      dataIndex: 'scheduledAt',
      key: 'scheduledAt',
      width: 130,
      render: (v: string) => v ? dayjs(v).format('MM-DD HH:mm') : '-',
    },
    {
      title: '操作',
      key: 'action',
      width: 150,
      onCell: () => ({ onClick: (e: React.MouseEvent) => e.stopPropagation() }),
      render: (_: unknown, record: PublishTask) => (
        <Space size={4}>
          {record.status === 'failed' && (
            <Button
              size="small"
              icon={<ReloadOutlined />}
              loading={retryLoadingId === record.id}
              onClick={() => handleRetry(record)}
            >
              重试
            </Button>
          )}
          {record.status !== 'publishing' && record.status !== 'queued' && (
            <Popconfirm
              title="确认删除此记录？"
              onConfirm={() => handleDelete(record)}
            >
              <Button
                size="small"
                danger
                icon={<DeleteOutlined />}
                loading={deleteLoadingId === record.id}
              >
                删除
              </Button>
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ]), [retryLoadingId, deleteLoadingId, handleRetry, handleDelete]);

  return (
    <>
      <Table
        columns={columns}
        dataSource={localRecords}
        rowKey="id"
        pagination={{ pageSize: 20 }}
        size="small"
        onRow={(record) => ({
          onClick: () => handleRowClick(record),
          style: { cursor: 'pointer' },
        })}
      />
      <Drawer
        title="发布记录详情"
        open={drawerVisible}
        onClose={handleDrawerClose}
        width={520}
        destroyOnClose
      >
        {selectedRecord ? (
          <Descriptions column={1} bordered size="small">
            <Descriptions.Item label="内容标题">
              {selectedRecord.contentTitle || '-'}
            </Descriptions.Item>
            <Descriptions.Item label="目标平台">
              <Tag>{platformLabels[selectedRecord.platform] || selectedRecord.platform}</Tag>
            </Descriptions.Item>
            <Descriptions.Item label="目标账号">
              {selectedRecord.accountName || selectedRecord.accountId || '-'}
            </Descriptions.Item>
            <Descriptions.Item label="状态">
              <PublishResultBadge status={selectedRecord.status} />
            </Descriptions.Item>
            <Descriptions.Item label="错误信息">
              {selectedRecord.errorMessage ? (
                <span style={{ color: 'var(--color-error, #cf1322)', wordBreak: 'break-all' }}>
                  {selectedRecord.errorMessage}
                </span>
              ) : (
                '-'
              )}
            </Descriptions.Item>
            <Descriptions.Item label="创建时间">
              {formatDateTime(selectedRecord.createdAt)}
            </Descriptions.Item>
            <Descriptions.Item label="计划时间">
              {formatDateTime(selectedRecord.scheduledAt)}
            </Descriptions.Item>
            <Descriptions.Item label="发布时间">
              {formatDateTime(selectedRecord.publishedAt)}
            </Descriptions.Item>
            <Descriptions.Item label="平台帖子 ID">
              {selectedRecord.platformPostId || '-'}
            </Descriptions.Item>
            <Descriptions.Item label="平台帖子链接">
              {selectedRecord.platformPostUrl ? (
                <a href={selectedRecord.platformPostUrl} target="_blank" rel="noopener noreferrer">
                  查看原帖
                </a>
              ) : (
                '-'
              )}
            </Descriptions.Item>
            <Descriptions.Item label="重试次数">
              {selectedRecord.retryCount ?? 0}
            </Descriptions.Item>
            <Descriptions.Item label="更新时间">
              {formatDateTime(selectedRecord.updatedAt)}
            </Descriptions.Item>
            <Descriptions.Item label="创建人">
              {selectedRecord.createdBy || '-'}
            </Descriptions.Item>
          </Descriptions>
        ) : (
          <Empty description="暂无详情数据" />
        )}
      </Drawer>
    </>
  );
};

export default PublishQueue;