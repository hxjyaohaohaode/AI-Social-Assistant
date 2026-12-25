import React, { useState, useEffect } from 'react';
import { Badge, Popover, List, Typography, Button, Empty, App } from 'antd';
import { BellOutlined } from '@ant-design/icons';
import { useWebSocketStore } from '@/store/useWebSocketStore';
import { markAsRead, markAllAsRead } from '@/services/notification';
import dayjs from 'dayjs';

const { Text } = Typography;

const NotificationPopover: React.FC = () => {
  const { message } = App.useApp();
  // P1-3 修复：使用选择器仅订阅 notifications，避免 isConnected/socket 变化触发过度渲染
  const notifications = useWebSocketStore((s) => s.notifications);
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    setUnreadCount(notifications.length);
  }, [notifications]);

  // P1-4 修复：添加错误处理，避免 API 失败时无用户反馈
  const handleMarkAllRead = async () => {
    try {
      await markAllAsRead();
      setUnreadCount(0);
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : '标记已读失败';
      message.error(errorMsg);
    }
  };

  const handleMarkRead = async (id: string) => {
    try {
      await markAsRead(id);
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : '标记已读失败';
      message.error(errorMsg);
    }
  };

  const content = (
    <div style={{ width: 360 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <Text strong>通知</Text>
        {unreadCount > 0 && (
          <Button type="link" size="small" onClick={handleMarkAllRead}>
            全部已读
          </Button>
        )}
      </div>
      {notifications.length === 0 ? (
        <Empty description="暂无通知" image={Empty.PRESENTED_IMAGE_SIMPLE} />
      ) : (
        <List
          size="small"
          dataSource={notifications.slice(0, 10)}
          renderItem={(item) => (
            <List.Item
              style={{ cursor: 'pointer' }}
              onClick={() => handleMarkRead(item.id)}
            >
              <List.Item.Meta
                title={item.title}
                description={
                  <>
                    <Text type="secondary" style={{ fontSize: 12 }}>{item.content}</Text>
                    <br />
                    <Text type="secondary" style={{ fontSize: 11 }}>
                      {dayjs(item.createdAt).format('MM-DD HH:mm')}
                    </Text>
                  </>
                }
              />
            </List.Item>
          )}
        />
      )}
    </div>
  );

  return (
    <Popover content={content} trigger="click" placement="bottomRight">
      <Badge count={unreadCount} size="small">
        <BellOutlined style={{ fontSize: 18, cursor: 'pointer' }} />
      </Badge>
    </Popover>
  );
};

export default NotificationPopover;