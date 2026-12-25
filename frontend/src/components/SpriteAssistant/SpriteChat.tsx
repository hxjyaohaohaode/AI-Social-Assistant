﻿﻿﻿﻿﻿﻿﻿﻿﻿import React, { useEffect, useRef, useState } from 'react';
import type { MenuProps } from 'antd';
import { useSpriteStore } from '@/store/useSpriteStore';
import { useChatPosition } from './useChatPosition';
import { useMarkdownRenderer } from './useMarkdownRenderer';
import { useChatEngine } from './useChatEngine';
import { useAssistantNotifications } from './useAssistantNotifications';
import ChatHeader from './ChatHeader';
import ChatMessageList from './ChatMessageList';
import ChatInputBar from './ChatInputBar';
import MemoryPanel from './MemoryPanel';
import type { SpriteChatProps } from './types';
import type { ScheduleReminder } from './types';

/**
 * 精灵聊天窗组件（任务1/8/10/14/19）
 *
 * 设计意图：作为布局编排层，组合 ChatHeader / ChatMessageList / ChatInputBar
 * 三个子组件，并通过 useChatEngine / useChatPosition / useMarkdownRenderer /
 * useAssistantNotifications 四个 Hook 注入状态与行为。
 *
 * 布局（任务1）：精灵球固定靠右，聊天窗始终从左侧展开
 * 自适应（任务8）：宽度 320-420px，高度 320-70vh
 */
const SpriteChat: React.FC<SpriteChatProps> = ({
  isMobile,
  spriteState,
  onStateChange,
  onClose,
  isOnRight,
  spritePosition,
  onPushNotification,
}) => {
  const messagesEndRef = useRef<HTMLDivElement>(null);
  // Task 25: 记忆面板显隐状态
  const [showMemoryPanel, setShowMemoryPanel] = useState(false);

  const getChatPosition = useChatPosition(spritePosition, isOnRight);
  const renderMarkdown = useMarkdownRenderer();

  const { messages, conversations, createConversation, switchConversation, deleteConversation, clearMessages } =
    useSpriteStore();

  // 任务19：日程提醒触发回调 - 将提醒内容注入消息流
  const handleScheduleFire = React.useCallback(
    (reminder: ScheduleReminder): void => {
      useSpriteStore.getState().addMessage({
        role: 'assistant',
        content: `⏰ 提醒时间到：**${reminder.content}**\n\n_（原始指令：${reminder.rawCommand}）_`,
      });
      onPushNotification?.();
    },
    [onPushNotification],
  );

  const {
    notifications,
    pushNotification,
    clearNotification,
    createScheduleFromText,
  } = useAssistantNotifications({
    onScheduleFire: handleScheduleFire,
  });

  const {
    inputValue,
    setInputValue,
    isSending,
    displayedContent,
    isTyping,
    sendCooldown,
    currentSteps,
    currentIntent,
    currentClarification,
    pendingAction,
    setPendingAction,
    selectedCapability,
    handleCapabilitySelect,
    learnedCount,
    handleFeedbackSubmit,
    handleClarificationSelect,
    handlePendingActionConfirm,
    handlePendingActionCancel,
    handleSend,
    handleStop,
    stopTyping,
  } = useChatEngine({
    onStateChange,
    onPushNotification,
    onTryCreateSchedule: createScheduleFromText,
  });

  // 消息或打字内容变化时，平滑滚动到底部
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, displayedContent]);

  // 任务14：组件挂载后做一次健康检查（示例：可由外部事件触发）
  // 此处保留接口，实际触发由后端 WebSocket 或定时拉取决定
  useEffect(() => {
    // 占位：保留 pushNotification 供外部调用
    // 实际生产中通过 WebSocket 订阅异常事件，调用 pushNotification
    void pushNotification;
  }, [pushNotification]);

  const handleKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const handleClose = (): void => {
    stopTyping();
    onClose();
  };

  // 历史对话下拉菜单 items
  const conversationItems: NonNullable<MenuProps['items']> = conversations.map((c) => ({
    key: c.id,
    label: (
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
        <span
          style={{
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            maxWidth: 160,
            flex: 1,
          }}
        >
          {c.title}
        </span>
        <span
          data-action="delete"
          style={{ color: '#E85D5D', fontSize: 14, padding: '0 4px', marginLeft: 8, userSelect: 'none' }}
        >
          ×
        </span>
      </div>
    ),
  }));

  const onConversationMenuClick: NonNullable<MenuProps['onClick']> = ({ key, domEvent }) => {
    if ((domEvent.target as HTMLElement).closest('[data-action="delete"]')) {
      deleteConversation(key);
    } else {
      switchConversation(key);
    }
  };

  const onNotificationClick = (n: typeof notifications[number]): void => {
    clearNotification(n.id);
  };

  const { left, top, width, height } = getChatPosition();

  return (
    <div
      className={`sprite-chat ${isMobile ? 'sprite-chat-mobile' : ''}`}
      role="dialog"
      aria-labelledby="assistant-title"
      style={{
        position: 'fixed',
        left,
        top,
        width,
        height,
        zIndex: 10000,
      }}
    >
      <ChatHeader
        spriteState={spriteState}
        onCreateConversation={() => createConversation()}
        conversationItems={conversationItems}
        onConversationMenuClick={onConversationMenuClick}
        onClearMessages={clearMessages}
        onClose={handleClose}
        selectedCategory={selectedCapability?.item.category ?? null}
        selectedCapabilityId={selectedCapability?.item.id ?? null}
        onCapabilitySelect={handleCapabilitySelect}
        notifications={notifications}
        onNotificationClick={onNotificationClick}
        learnedCount={learnedCount}
      />
      <ChatMessageList
        messages={messages}
        displayedContent={displayedContent}
        isTyping={isTyping}
        isSending={isSending}
        renderMarkdown={renderMarkdown}
        messagesEndRef={messagesEndRef}
        currentSteps={currentSteps}
        currentIntent={currentIntent}
        currentClarification={currentClarification}
        pendingAction={pendingAction}
        onFeedbackSubmit={handleFeedbackSubmit}
        onClarificationSelect={handleClarificationSelect}
        onPendingActionConfirm={handlePendingActionConfirm}
        onPendingActionCancel={handlePendingActionCancel}
      />
      <ChatInputBar
        inputValue={inputValue}
        onInputChange={setInputValue}
        onKeyDown={handleKeyDown}
        isSending={isSending}
        isTyping={isTyping}
        sendCooldown={sendCooldown}
        onSend={handleSend}
        onStop={handleStop}
        onToggleMemoryPanel={() => setShowMemoryPanel((v) => !v)}
        isMemoryPanelOpen={showMemoryPanel}
      />
      {/* Task 25: 记忆面板（玻璃质感侧栏，展示助手检索到的相关记忆） */}
      {showMemoryPanel && (
        <MemoryPanel
          currentUserMessage={messages.filter((m) => m.role === 'user').slice(-1)[0]?.content}
          onClose={() => setShowMemoryPanel(false)}
        />
      )}
      {/* 任务15：待确认操作由外部触发时设置（保留 setPendingAction 接口） */}
      <PendingActionBridge setPendingAction={setPendingAction} />
    </div>
  );
};

/**
 * 任务15：待确认操作桥接组件
 * 设计意图：将 setPendingAction 暴露为 ref 接口，供外部调用触发确认弹窗
 * 当前为占位实现，生产中可通过 context 或事件总线触发
 */
const PendingActionBridge: React.FC<{
  setPendingAction: (action: import('./types').PendingAction | null) => void;
}> = ({ setPendingAction }) => {
  // 占位：保留接口供未来扩展
  void setPendingAction;
  return null;
};

export default SpriteChat;
