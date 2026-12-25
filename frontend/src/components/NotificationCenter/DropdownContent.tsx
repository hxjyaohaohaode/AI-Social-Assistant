import React, { useMemo } from 'react';
import { Dropdown, Empty, Space, Tag, Tooltip, Typography } from 'antd';
import type { MenuProps } from 'antd';
import dayjs from 'dayjs';
import type { Notification } from '@/services/notification';
import {
  CATEGORY_MAP,
  inferCategory,
  type NotificationCategory,
  type CategoryMeta,
  type ActiveCategory,
} from './constants';

const { Text } = Typography;

/**
 * 通知中心下拉面板内容（从 NotificationCenter.tsx 抽离）
 *
 * 设计规范合规：
 * - 玻璃质感容器（由 .less 定义）
 * - 透明边框（规范 7.1）
 * - Spring 动效（规范 6.2）
 * - 无 Emoji 图标，使用色点 + 文字
 *
 * 功能：
 * - 顶部标题栏（刷新 / 筛选菜单）
 * - 当前筛选条件 Tag（可关闭）
 * - 通知列表（最多 30 条，点击标记已读）
 * - 底部操作栏（全部已读 / 清空）
 */
interface DropdownContentProps {
  activeCategory: ActiveCategory;
  loading: boolean;
  filteredNotifications: Notification[];
  mergedNotifications: Notification[];
  unreadCount: number;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onClear: () => void;
  onRefresh: () => void;
  onSetActiveCategory: (cat: ActiveCategory) => void;
}

const DropdownContent: React.FC<DropdownContentProps> = ({
  activeCategory,
  loading,
  filteredNotifications,
  mergedNotifications,
  unreadCount,
  onMarkRead,
  onMarkAllRead,
  onClear,
  onRefresh,
  onSetActiveCategory,
}) => {
  /** 筛选下拉菜单 */
  const filterMenuItems: MenuProps['items'] = useMemo(() => [
    { key: 'all', label: '全部通知' },
    { key: 'unread', label: `未读 (${unreadCount})` },
    { type: 'divider' },
    ...(Object.entries(CATEGORY_MAP) as Array<[NotificationCategory, CategoryMeta]>).map(
      ([key, meta]) => ({
        key,
        label: (
          <Space size={6}>
            <span
              style={{
                display: 'inline-block',
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: meta.color,
              }}
            />
            {meta.label}
          </Space>
        ),
      }),
    ),
    { type: 'divider' },
    { key: 'markAll', label: '全部标记已读' },
    { key: 'clear', label: '清空通知', danger: true },
  ], [unreadCount]);

  const handleFilterMenuClick: MenuProps['onClick'] = ({ key }) => {
    if (key === 'markAll') {
      onMarkAllRead();
    } else if (key === 'clear') {
      onClear();
    } else {
      onSetActiveCategory(key as ActiveCategory);
    }
  };

  return (
    <div className="notif-center">
      <div className="notif-center__header">
        <Text strong>通知中心</Text>
        <Space size={8}>
          <Tooltip title="刷新">
            <button
              type="button"
              className="notif-center__icon-btn"
              onClick={onRefresh}
              aria-label="刷新通知"
            >
              ↻
            </button>
          </Tooltip>
          <Tooltip title="筛选 / 全部已读 / 清空">
            <Dropdown
              trigger={['click']}
              menu={{
                items: filterMenuItems,
                onClick: handleFilterMenuClick,
                selectedKeys: [activeCategory],
              }}
            >
              <button
                type="button"
                className="notif-center__icon-btn"
                aria-label="通知设置"
              >
                ⋯
              </button>
            </Dropdown>
          </Tooltip>
        </Space>
      </div>

      {activeCategory !== 'all' && (
        <div className="notif-center__filter-bar">
          <Tag
            closable
            onClose={() => onSetActiveCategory('all')}
            style={{ borderRadius: 6 }}
          >
            {activeCategory === 'unread'
              ? '未读'
              : CATEGORY_MAP[activeCategory as NotificationCategory]?.label ?? activeCategory}
          </Tag>
        </div>
      )}

      <div className="notif-center__list">
        {loading && mergedNotifications.length === 0 ? (
          <div className="notif-center__loading">加载中...</div>
        ) : filteredNotifications.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="暂无通知"
            style={{ padding: '24px 0' }}
          />
        ) : (
          filteredNotifications.slice(0, 30).map((n) => {
            const category = inferCategory(n.type);
            const meta = CATEGORY_MAP[category];
            return (
              <div
                key={n.id}
                className={`notif-center__item${n.isRead ? '' : ' notif-center__item--unread'}`}
                onClick={() => !n.isRead && onMarkRead(n.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !n.isRead) onMarkRead(n.id);
                }}
              >
                <span
                  className="notif-center__dot"
                  style={{ background: meta.color }}
                  aria-hidden="true"
                />
                <div className="notif-center__content">
                  <div className="notif-center__title-row">
                    <Text strong className="notif-center__title">
                      {n.title || '(无标题)'}
                    </Text>
                    {!n.isRead && <span className="notif-center__badge" aria-label="未读" />}
                  </div>
                  {n.body && (
                    <Text type="secondary" className="notif-center__body">
                      {n.body}
                    </Text>
                  )}
                  <div className="notif-center__meta">
                    <Tag
                      style={{
                        borderRadius: 4,
                        fontSize: 11,
                        background: `${meta.color}14`,
                        border: 'none',
                        color: meta.color,
                      }}
                    >
                      {meta.label}
                    </Tag>
                    <Text type="secondary" style={{ fontSize: 11 }}>
                      {dayjs(n.createdAt).format('MM-DD HH:mm')}
                    </Text>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {mergedNotifications.length > 0 && (
        <div className="notif-center__footer">
          <button
            type="button"
            className="notif-center__footer-btn"
            onClick={onMarkAllRead}
          >
            全部标记已读
          </button>
          <span className="notif-center__footer-separator">·</span>
          <button
            type="button"
            className="notif-center__footer-btn notif-center__footer-btn--danger"
            onClick={onClear}
          >
            清空通知
          </button>
        </div>
      )}
    </div>
  );
};

export default DropdownContent;
