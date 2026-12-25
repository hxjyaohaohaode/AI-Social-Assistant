import React from 'react';
import { Dropdown } from 'antd';
import type { MenuProps } from 'antd';
import { Plus, X, History, Trash2, Bell } from 'lucide-react';
import { SpriteStateIcon } from './icons';
import type { SpriteState } from './icons';
import CapabilityMatrix from './CapabilityMatrix';
import EvolutionPanel from './EvolutionPanel';
import type { CapabilityCategory, CapabilityItem, AssistantNotification } from './types';

/**
 * 聊天窗头部（任务10/14/20）
 *
 * 设计意图：
 * - 精灵状态图标 + 标题 + 副标题
 * - 能力矩阵切换按钮（任务10）
 * - 自我进化按钮（任务20）
 * - 通知徽章（任务14）
 * - 新建/历史/清除/关闭 操作组
 *
 * 视觉：所有按钮采用浮动无边框样式（规范 7.1）
 */
interface ChatHeaderProps {
  spriteState: SpriteState;
  onCreateConversation: () => void;
  conversationItems: NonNullable<MenuProps['items']>;
  onConversationMenuClick: NonNullable<MenuProps['onClick']>;
  onClearMessages: () => void;
  onClose: () => void;
  // 任务10：能力矩阵
  selectedCategory: CapabilityCategory | null;
  selectedCapabilityId: string | null;
  onCapabilitySelect: (item: CapabilityItem) => void;
  // 任务14：通知
  notifications: AssistantNotification[];
  onNotificationClick: (n: AssistantNotification) => void;
  // 任务20：进化
  learnedCount: number;
}

const ChatHeader: React.FC<ChatHeaderProps> = ({
  spriteState,
  onCreateConversation,
  conversationItems,
  onConversationMenuClick,
  onClearMessages,
  onClose,
  selectedCategory,
  selectedCapabilityId,
  onCapabilitySelect,
  notifications,
  onNotificationClick,
  learnedCount,
}) => {
  const hasNotifications = notifications.length > 0;

  return (
    <div className="sprite-chat-header">
      <span className="sprite-chat-emoji" aria-hidden="true">
        <SpriteStateIcon state={spriteState} size={20} color="var(--primary-color, #4A6FA5)" />
      </span>
      <div className="sprite-chat-title-wrapper">
        <span id="assistant-title" className="sprite-chat-title">小势</span>
        <span className="sprite-chat-subtitle">——全知全能的系统助手</span>
      </div>
      <div className="sprite-chat-actions">
        {/* 任务10：能力矩阵 */}
        <CapabilityMatrix
          selectedCategory={selectedCategory}
          selectedCapabilityId={selectedCapabilityId}
          onSelect={onCapabilitySelect}
        />
        {/* 任务20：自我进化 */}
        <EvolutionPanel learnedCount={learnedCount} />
        {/* 任务14：通知 */}
        {hasNotifications && (
          <Dropdown
            menu={{
              items: notifications.map((n) => ({
                key: n.id,
                label: (
                  <div
                    className={`sprite-notification-item is-${n.type === 'offline' || n.type === 'task_failed' ? 'error' : 'warning'}`}
                    onClick={() => onNotificationClick(n)}
                  >
                    <div className="sprite-notification-title">{n.title}</div>
                    <div className="sprite-notification-detail">{n.detail}</div>
                  </div>
                ),
              })),
            }}
            trigger={['click']}
            placement="bottomRight"
            getPopupContainer={() => document.getElementById('sprite-dropdown-portal') || document.body}
          >
            <button
              type="button"
              className="sprite-toolbar-button is-active"
              title="异常通知"
              aria-label={`${notifications.length}条异常通知`}
            >
              <Bell size={16} strokeWidth={1.75} />
              <span
                style={{
                  marginLeft: 2,
                  fontSize: 10,
                  color: '#E85D5D',
                  fontWeight: 600,
                }}
              >
                {notifications.length}
              </span>
            </button>
          </Dropdown>
        )}
        {/* 新建对话 */}
        <button
          type="button"
          className="sprite-toolbar-button"
          onClick={onCreateConversation}
          title="新建对话"
          aria-label="新建对话"
        >
          <Plus size={16} strokeWidth={1.75} />
        </button>
        {/* 历史对话 */}
        <Dropdown
          menu={{ items: conversationItems, onClick: onConversationMenuClick }}
          trigger={['click']}
          placement="bottomRight"
          arrow
          getPopupContainer={() => document.getElementById('sprite-dropdown-portal') || document.body}
        >
          <button
            type="button"
            className="sprite-toolbar-button"
            title="历史对话"
            aria-label="历史对话"
          >
            <History size={16} strokeWidth={1.75} />
          </button>
        </Dropdown>
        {/* 清除当前 */}
        <button
          type="button"
          className="sprite-toolbar-button"
          onClick={onClearMessages}
          title="清除当前对话"
          aria-label="清除当前对话"
        >
          <Trash2 size={16} strokeWidth={1.75} />
        </button>
        {/* 关闭 */}
        <button
          type="button"
          className="sprite-toolbar-button"
          onClick={onClose}
          title="关闭"
          aria-label="关闭"
        >
          <X size={16} strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );
};

export default ChatHeader;
