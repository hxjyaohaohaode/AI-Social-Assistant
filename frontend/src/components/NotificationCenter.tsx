/**
 * NotificationCenter —— 统一通知中心（任务4.2）
 *
 * 设计依据：
 *   - 顶部铃铛图标（带未读徽章，6.3 微交互）
 *   - 点击展开下拉面板（宽 380px，玻璃质感 4.2）
 *   - 通知类型：任务进度 / AI 生成完成 / 审核结果 / 账号异常 / 线索提醒 / 系统通知
 *   - 支持已读 / 未读 / 全部已读 / 清空
 *   - 支持通知分类筛选
 *   - 调用后端 API：GET /api/notifications, POST /api/notifications/read
 *   - WebSocket 实时推送新通知（订阅 useWebSocketStore）
 *
 * 与 layouts/components/NotificationPopover.tsx 的关系：
 *   - NotificationPopover 仅展示 WebSocket 实时通知（无分类、无分页、无历史）
 *   - NotificationCenter 为增强版，支持 API 分页拉取 + 分类筛选 + 持久化已读
 *   - 替换 HeaderBar 中的 NotificationPopover 引用
 *
 * 架构说明：
 *   - 常量与分类推断抽离到 ./NotificationCenter/constants
 *   - 下拉面板内容抽离到 ./NotificationCenter/DropdownContent
 *   - 主文件聚焦状态管理与 WebSocket 合并逻辑
 *
 * 信息时效：截至 2026-07-19
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, Dropdown } from 'antd';
import { BellOutlined } from '@ant-design/icons';
import { useWebSocketStore } from '@/store/useWebSocketStore';
import {
  getNotifications,
  markAsRead,
  markAllAsRead,
  type Notification,
} from '@/services/notification';
import DropdownContent from './NotificationCenter/DropdownContent';
import {
  inferCategory,
  type ActiveCategory,
  type NotificationCategory,
} from './NotificationCenter/constants';
import './NotificationCenter.less';

interface NotificationCenterProps {
  /** 是否启用 WebSocket 实时通知合并（默认 true） */
  enableWebSocket?: boolean;
}

const NotificationCenter: React.FC<NotificationCenterProps> = ({
  enableWebSocket = true,
}) => {
  // API 拉取的历史通知
  const [apiNotifications, setApiNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeCategory, setActiveCategory] = useState<ActiveCategory>('all');
  // WebSocket 实时通知（订阅 store，仅在 enableWebSocket=true 时使用）
  const wsNotifications = useWebSocketStore((s) => (enableWebSocket ? s.notifications : []));
  const clearWsNotifications = useWebSocketStore((s) => s.clearNotifications);

  /** 合并 API 历史 + WebSocket 实时通知，按时间倒序去重 */
  const mergedNotifications = useMemo<Notification[]>(() => {
    const wsMapped: Notification[] = wsNotifications.map((n) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      body: n.content,
      isRead: false,
      createdAt: n.createdAt,
    }));
    const map = new Map<string, Notification>();
    [...apiNotifications, ...wsMapped].forEach((n) => {
      map.set(n.id, n);
    });
    return Array.from(map.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }, [apiNotifications, wsNotifications]);

  const unreadCount = useMemo(
    () => mergedNotifications.filter((n) => !n.isRead).length,
    [mergedNotifications],
  );

  /** 拉取历史通知 */
  const fetchNotifications = useCallback(async () => {
    setLoading(true);
    try {
      const result = await getNotifications({ page: 1, pageSize: 50 });
      const items = result.data?.items ?? [];
      setApiNotifications(items);
    } catch {
      // 静默失败，避免打扰用户
      setApiNotifications([]);
    } finally {
      setLoading(false);
    }
  }, []);

  /** 单条标记已读 */
  const handleMarkRead = useCallback(
    async (id: string) => {
      // 本地立即更新
      setApiNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
      );
      try {
        await markAsRead(id);
      } catch {
        // 后端失败时静默，UI 已更新
      }
    },
    [],
  );

  /** 全部标记已读 */
  const handleMarkAllRead = useCallback(async () => {
    setApiNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    clearWsNotifications();
    try {
      await markAllAsRead();
    } catch {
      // 静默
    }
  }, [clearWsNotifications]);

  /** 清空通知（仅清空 WebSocket 缓存，API 历史通过 markAllAsRead 标记） */
  const handleClear = useCallback(() => {
    clearWsNotifications();
    setApiNotifications([]);
  }, [clearWsNotifications]);

  // 首次挂载拉取一次
  useEffect(() => {
    fetchNotifications();
  }, [fetchNotifications]);

  // 按分类筛选
  const filteredNotifications = useMemo(() => {
    if (activeCategory === 'all') return mergedNotifications;
    if (activeCategory === 'unread') return mergedNotifications.filter((n) => !n.isRead);
    return mergedNotifications.filter(
      (n) => inferCategory(n.type) === (activeCategory as NotificationCategory),
    );
  }, [mergedNotifications, activeCategory]);

  return (
    <Dropdown
      overlayClassName="notif-center-dropdown"
      dropdownRender={() => (
        <DropdownContent
          activeCategory={activeCategory}
          loading={loading}
          filteredNotifications={filteredNotifications}
          mergedNotifications={mergedNotifications}
          unreadCount={unreadCount}
          onMarkRead={handleMarkRead}
          onMarkAllRead={handleMarkAllRead}
          onClear={handleClear}
          onRefresh={fetchNotifications}
          onSetActiveCategory={setActiveCategory}
        />
      )}
      trigger={['click']}
      placement="bottomRight"
    >
      <Badge count={unreadCount} size="small" offset={[-2, 2]}>
        <button
          type="button"
          className="notif-center__trigger"
          aria-label={`通知中心，${unreadCount} 条未读`}
        >
          <BellOutlined style={{ fontSize: 18 }} />
        </button>
      </Badge>
    </Dropdown>
  );
};

export default NotificationCenter;
